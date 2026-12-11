import { useMemo, useState } from 'react'
import { api, errorMessage } from '../api'
import { normalize, useWorkspace, ws } from '../state'
import { ui } from './Dialogs'

export const TAG_COLORS = ['#e07a5f', '#f2cc8f', '#81b29a', '#6d9dc5', '#b8a1d9', '#e9c46a', '#f4a261', '#c1666b', '#5fa8d3', '#9aa0a6']

export function TagInput({ entityId, tagIds, onChange }: { entityId: string; tagIds: string[]; onChange: (ids: string[]) => void }) {
  const state = useWorkspace()
  const [draft, setDraft] = useState('')
  const [open, setOpen] = useState(false)

  const suggestions = useMemo(() => {
    const q = normalize(draft.trim())
    return state.tags.filter((t) => !tagIds.includes(t.id) && normalize(t.name).includes(q)).slice(0, 8)
  }, [state.tags, tagIds, draft])

  const save = async (ids: string[]) => {
    onChange(ids)
    try {
      await api.entities.setTags(entityId, ids)
      ws.patchEntity(entityId, { tagIds: ids })
    } catch (err) {
      ui.toast(errorMessage(err), 'error')
    }
  }

  const addByName = async (name: string) => {
    const clean = name.trim()
    if (!clean) return
    let tag = state.tags.find((t) => normalize(t.name) === normalize(clean))
    if (!tag) {
      tag = await api.tags.save({ id: '', name: clean, color: TAG_COLORS[state.tags.length % TAG_COLORS.length] })
      await ws.reloadTags()
    }
    if (!tagIds.includes(tag.id)) await save([...tagIds, tag.id])
    setDraft('')
  }

  return (
    <div className="chips-row">
      <span className="chips-label">Tags</span>
      <div className="chips">
        {tagIds.map((id) => {
          const t = state.tags.find((x) => x.id === id)
          if (!t) return null
          return (
            <span key={id} className="chip tag-chip" style={{ background: `${t.color}33`, borderColor: t.color }}>
              #{t.name}
              <button className="chip-x" onClick={() => save(tagIds.filter((x) => x !== id))}>
                ×
              </button>
            </span>
          )
        })}
        <div className="picker inline">
          <input
            className="chip-input"
            value={draft}
            placeholder="Ajouter un tag…"
            onFocus={() => setOpen(true)}
            onBlur={() => setTimeout(() => setOpen(false), 150)}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ',') {
                e.preventDefault()
                addByName(draft)
              }
            }}
          />
          {open && (suggestions.length > 0 || draft.trim()) && (
            <div className="picker-menu">
              {suggestions.map((t) => (
                <button key={t.id} className="picker-option" onMouseDown={(e) => (e.preventDefault(), addByName(t.name))}>
                  <span className="tag-dot" style={{ background: t.color }} /> {t.name}
                </button>
              ))}
              {draft.trim() && !state.tags.some((t) => normalize(t.name) === normalize(draft.trim())) && (
                <button className="picker-option" onMouseDown={(e) => (e.preventDefault(), addByName(draft))}>
                  ＋ Créer le tag « {draft.trim()} »
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
