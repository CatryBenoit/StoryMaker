import { useMemo, useRef, useState } from 'react'
import { api, errorMessage } from '../api'
import { matchEntities, typeLook, useWorkspace, ws } from '../state'
import { ui } from './Dialogs'

/** Pastille cliquable affichant le nom actuel d'une fiche. */
export function EntityChip({ id, onRemove }: { id: string; onRemove?: () => void }) {
  const state = useWorkspace()
  const e = state.entityById.get(id)
  const look = typeLook(state, e?.typeId ?? null)
  return (
    <span className={`chip entity-chip ${e ? '' : 'broken'}`} style={{ borderColor: e ? look.color : undefined }}>
      <button className="chip-main" onClick={() => e && ws.openEntity(id)} title={e ? 'Ouvrir la fiche' : 'Fiche supprimée'}>
        {look.icon} {e?.name ?? 'lien cassé'}
      </button>
      {onRemove && (
        <button className="chip-x" onClick={onRemove} title="Retirer">
          ×
        </button>
      )}
    </span>
  )
}

/**
 * Champ de saisie pour choisir une fiche (avec création à la volée).
 * `typeId` limite le choix à un type de fiche.
 */
export function EntityPicker({
  typeId,
  exclude = [],
  onPick,
  placeholder = 'Lier une fiche…'
}: {
  typeId?: string | null
  exclude?: string[]
  onPick: (id: string) => void
  placeholder?: string
}) {
  const state = useWorkspace()
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [index, setIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)

  const options = useMemo(() => {
    const pool = state.entities.filter((e) => !exclude.includes(e.id))
    const found = matchEntities(pool, query, 8, typeId ?? undefined).map((m) => ({ kind: 'entity' as const, entity: m.entity }))
    const q = query.trim()
    const create = q && !found.some((f) => f.entity.name.toLowerCase() === q.toLowerCase()) ? [{ kind: 'create' as const, name: q }] : []
    return [...found, ...create]
  }, [state.entities, query, typeId, exclude])

  const choose = async (i: number) => {
    const opt = options[i]
    if (!opt) return
    if (opt.kind === 'entity') onPick(opt.entity.id)
    else {
      try {
        const e = await api.entities.create(typeId ?? null, opt.name)
        ws.upsertEntity(e)
        onPick(e.id)
      } catch (err) {
        ui.toast(errorMessage(err), 'error')
      }
    }
    setQuery('')
    setIndex(0)
  }

  const targetType = typeId ? state.typeById.get(typeId) : null

  return (
    <div className="picker">
      <input
        ref={inputRef}
        className="input small"
        value={query}
        placeholder={placeholder}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => {
          setQuery(e.target.value)
          setIndex(0)
          setOpen(true)
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') (e.preventDefault(), setIndex((i) => Math.min(i + 1, options.length - 1)))
          if (e.key === 'ArrowUp') (e.preventDefault(), setIndex((i) => Math.max(i - 1, 0)))
          if (e.key === 'Enter') (e.preventDefault(), choose(index))
          if (e.key === 'Escape') inputRef.current?.blur()
        }}
      />
      {open && options.length > 0 && (
        <div className="picker-menu">
          {options.map((o, i) =>
            o.kind === 'entity' ? (
              <button key={o.entity.id} className={`picker-option ${i === index ? 'active' : ''}`} onMouseDown={(e) => (e.preventDefault(), choose(i))}>
                {typeLook(state, o.entity.typeId).icon} {o.entity.name}
              </button>
            ) : (
              <button key="create" className={`picker-option ${i === index ? 'active' : ''}`} onMouseDown={(e) => (e.preventDefault(), choose(i))}>
                ＋ Créer {targetType ? `${targetType.name.toLowerCase()} ` : 'la fiche libre '}« {o.name} »
              </button>
            )
          )}
        </div>
      )}
    </div>
  )
}
