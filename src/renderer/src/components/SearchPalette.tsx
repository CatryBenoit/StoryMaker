import { useEffect, useMemo, useState } from 'react'
import type { SearchResult, StorySearchResult } from '@shared/types'
import { STORY_KIND_ICON, STORY_KIND_LABEL } from '@shared/story'
import { api } from '../api'
import { createEntity } from '../actions'
import { matchEntities, typeLook, useWorkspace, ws } from '../state'

type Row = { kind: 'entity'; id: string; snippet: string | null } | { kind: 'story'; id: string; snippet: string | null } | { kind: 'create'; name: string } | { kind: 'advanced' }

/** Recherche rapide (Ctrl+K) : noms, alias et contenu des fiches. */
export function SearchPalette({ onClose }: { onClose: () => void }) {
  const state = useWorkspace()
  const [query, setQuery] = useState('')
  const [fullText, setFullText] = useState<SearchResult[]>([])
  const [storyHits, setStoryHits] = useState<StorySearchResult[]>([])
  const [index, setIndex] = useState(0)

  useEffect(() => {
    const q = query.trim()
    if (!q) {
      setFullText([])
      setStoryHits([])
      return
    }
    const t = setTimeout(() => {
      api.search
        .run({ text: q })
        .then(setFullText)
        .catch(() => setFullText([]))
      api.story
        .search(q)
        .then(setStoryHits)
        .catch(() => setStoryHits([]))
    }, 120)
    return () => clearTimeout(t)
  }, [query])

  const rows = useMemo<Row[]>(() => {
    const byName = matchEntities(state.entities, query, 8)
    const seen = new Set(byName.map((m) => m.entity.id))
    const out: Row[] = byName.map((m) => ({ kind: 'entity', id: m.entity.id, snippet: null }))
    for (const r of fullText) {
      if (out.length >= 30) break
      if (seen.has(r.entity.id)) {
        const row = out.find((x) => x.kind === 'entity' && x.id === r.entity.id)
        if (row && row.kind === 'entity') row.snippet = r.snippet
        continue
      }
      seen.add(r.entity.id)
      out.push({ kind: 'entity', id: r.entity.id, snippet: r.snippet })
    }
    for (const r of storyHits.slice(0, 10)) out.push({ kind: 'story', id: r.node.id, snippet: r.snippet })
    const q = query.trim()
    if (q && !byName.some((m) => m.entity.name.toLowerCase() === q.toLowerCase())) out.push({ kind: 'create', name: q })
    out.push({ kind: 'advanced' })
    return out
  }, [state.entities, query, fullText, storyHits])

  useEffect(() => setIndex(0), [query])

  const choose = (row: Row | undefined) => {
    if (!row) return
    onClose()
    if (row.kind === 'entity') ws.openEntity(row.id)
    else if (row.kind === 'story') ws.openStory(row.id)
    else if (row.kind === 'create') createEntity(null, row.name)
    else ws.show({ kind: 'search' })
  }

  return (
    <div className="modal-backdrop top" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="palette">
        <input
          className="palette-input"
          autoFocus
          placeholder="Chercher une fiche, une scène, un mot dans les textes…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onClose()
            if (e.key === 'ArrowDown') (e.preventDefault(), setIndex((i) => Math.min(i + 1, rows.length - 1)))
            if (e.key === 'ArrowUp') (e.preventDefault(), setIndex((i) => Math.max(i - 1, 0)))
            if (e.key === 'Enter') (e.preventDefault(), choose(rows[index]))
          }}
        />
        <div className="palette-results">
          {rows.map((row, i) => {
            const active = i === index ? 'active' : ''
            if (row.kind === 'create')
              return (
                <button key="create" className={`palette-row ${active}`} onMouseEnter={() => setIndex(i)} onClick={() => choose(row)}>
                  <span className="palette-icon">＋</span> Créer la fiche libre « {row.name} »
                </button>
              )
            if (row.kind === 'advanced')
              return (
                <button key="adv" className={`palette-row ${active}`} onMouseEnter={() => setIndex(i)} onClick={() => choose(row)}>
                  <span className="palette-icon">🧭</span> Recherche avancée (filtres par type, tag, champ…)
                </button>
              )
            if (row.kind === 'story') {
              const n = state.storyById.get(row.id)
              if (!n) return null
              return (
                <button key={`s${row.id}`} className={`palette-row ${active}`} onMouseEnter={() => setIndex(i)} onClick={() => choose(row)}>
                  <span className="palette-icon">{STORY_KIND_ICON[n.kind]}</span>
                  <span className="grow">
                    <span>{n.title}</span>
                    {row.snippet && <Snippet text={row.snippet} />}
                  </span>
                  <span className="muted small">{STORY_KIND_LABEL[n.kind]}</span>
                </button>
              )
            }
            const e = state.entityById.get(row.id)
            if (!e) return null
            const look = typeLook(state, e.typeId)
            return (
              <button key={row.id} className={`palette-row ${active}`} onMouseEnter={() => setIndex(i)} onClick={() => choose(row)}>
                <span className="palette-icon">{look.icon}</span>
                <span className="grow">
                  <span>{e.name}</span>
                  {e.aliases.length > 0 && <span className="muted small"> · {e.aliases.join(', ')}</span>}
                  {row.snippet && <Snippet text={row.snippet} />}
                </span>
                <span className="muted small">{look.name}</span>
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}

/** Affiche un extrait où les termes trouvés sont entourés de \u0001 … \u0002. */
export function Snippet({ text }: { text: string }) {
  const parts = text.split(/(\u0001[^\u0002]*\u0002)/g)
  return (
    <span className="snippet">
      {parts.map((p, i) => (p.startsWith('\u0001') ? <mark key={i}>{p.slice(1, -1)}</mark> : <span key={i}>{p}</span>))}
    </span>
  )
}
