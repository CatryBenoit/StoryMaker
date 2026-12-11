import { useEffect, useMemo, useState } from 'react'
import type { EntitySummary, SearchResult } from '@shared/types'
import { FREE_TYPE } from '@shared/types'
import { api, assetUrl, errorMessage } from '../api'
import { closeProject, exportCurrentProject, promptNewEntity } from '../actions'
import { matchEntities, typeLook, useWorkspace, ws, type ListFilter, type WorkspaceState } from '../state'
import { AdvancedSearch } from './AdvancedSearch'
import { ui } from './Dialogs'
import { EntityEditor } from './EntityEditor'
import { CalendarEditor } from './CalendarEditor'
import { FamilyTree } from './FamilyTree'
import { IssuesView } from './IssuesView'
import { Timeline } from './Timeline'
import { StoryView } from './StoryView'
import { ToolsView } from './ToolsView'
import { AiView } from './AiView'
import { KnowledgeView, Kanban, StoryGraph, ThreadsView } from './StoryBoards'
import { RelationGraph } from './RelationGraph'
import { SearchPalette } from './SearchPalette'
import { TagManager } from './TagManager'
import { TypeManager } from './TypeManager'

export function Workspace() {
  const state = useWorkspace()
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [tagManagerOpen, setTagManagerOpen] = useState(false)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey
      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPaletteOpen(true)
      } else if (mod && e.key.toLowerCase() === 'n') {
        e.preventDefault()
        const f = ws.get().filter
        promptNewEntity(f.kind === 'type' ? (ws.get().typeById.get(f.typeId) ?? null) : null)
      } else if (e.altKey && e.key === 'ArrowLeft') {
        ws.back()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <div className="workspace">
      <Sidebar state={state} onSearch={() => setPaletteOpen(true)} onManageTags={() => setTagManagerOpen(true)} />
      {(state.view.kind === 'entity' || state.view.kind === 'none') && <EntityList state={state} />}
      <main className="main">
        {state.view.kind === 'entity' && <EntityEditor key={state.view.id} id={state.view.id} />}
        {state.view.kind === 'types' && <TypeManager initialTypeId={state.view.typeId} />}
        {state.view.kind === 'search' && <AdvancedSearch key={state.view.savedId ?? 'new'} savedId={state.view.savedId} />}
        {state.view.kind === 'graph' && <RelationGraph key={state.view.focusId ?? 'all'} focusId={state.view.focusId} />}
        {state.view.kind === 'family' && <FamilyTree key={state.view.focusId ?? 'all'} focusId={state.view.focusId} />}
        {state.view.kind === 'timeline' && <Timeline key={state.view.focusId ?? 'all'} focusId={state.view.focusId} />}
        {state.view.kind === 'calendar' && <CalendarEditor />}
        {state.view.kind === 'issues' && <IssuesView />}
        {state.view.kind === 'story' && <StoryView id={state.view.id} />}
        {state.view.kind === 'kanban' && <Kanban />}
        {state.view.kind === 'storyGraph' && <StoryGraph />}
        {state.view.kind === 'threads' && <ThreadsView />}
        {state.view.kind === 'knowledge' && <KnowledgeView />}
        {state.view.kind === 'tools' && <ToolsView />}
        {state.view.kind === 'ai' && <AiView {...state.view} />}
        {state.view.kind === 'none' && <Welcome state={state} />}
      </main>
      {paletteOpen && <SearchPalette onClose={() => setPaletteOpen(false)} />}
      {tagManagerOpen && <TagManager onClose={() => setTagManagerOpen(false)} />}
    </div>
  )
}

function Sidebar({ state, onSearch, onManageTags }: { state: WorkspaceState; onSearch: () => void; onManageTags: () => void }) {
  const counts = useMemo(() => {
    const c = new Map<string, number>()
    for (const e of state.entities) c.set(e.typeId ?? FREE_TYPE, (c.get(e.typeId ?? FREE_TYPE) ?? 0) + 1)
    return c
  }, [state.entities])

  const [issueCount, setIssueCount] = useState(0)
  useEffect(() => {
    const t = setTimeout(() => {
      api.timeline
        .issues()
        .then((i) => setIssueCount(i.length))
        .catch(() => setIssueCount(0))
    }, 300)
    return () => clearTimeout(t)
  }, [state.entities, state.relationsVersion, state.calendar])

  const listVisible = state.view.kind === 'entity' || state.view.kind === 'none'
  const isActive = (f: ListFilter) => listVisible && JSON.stringify(state.filter) === JSON.stringify(f)
  const pick = (f: ListFilter) => {
    ws.setFilter(f)
    if (!listVisible) ws.show({ kind: 'none' })
  }

  return (
    <nav className="sidebar">
      <div className="sidebar-project">
        <button className="link-btn" onClick={() => closeProject()} title="Revenir à la liste des projets">
          ← Projets
        </button>
        <div className="project-name" title={state.project?.description}>
          {state.project?.name}
        </div>
      </div>

      <button className="search-trigger" onClick={onSearch}>
        🔍 Rechercher… <kbd>Ctrl K</kbd>
      </button>

      <div className="nav-section">
        <NavItem label="Toutes les fiches" icon="📚" count={state.entities.length} active={isActive({ kind: 'all' })} onClick={() => pick({ kind: 'all' })} />
        <NavItem
          label="Fiches à classer"
          icon="📝"
          count={counts.get(FREE_TYPE) ?? 0}
          active={isActive({ kind: 'free' })}
          onClick={() => pick({ kind: 'free' })}
        />
      </div>

      <div className="nav-section">
        <div className="nav-title">Types</div>
        {state.types.map((t) => (
          <NavItem
            key={t.id}
            label={t.name}
            icon={t.icon}
            color={t.color}
            count={counts.get(t.id) ?? 0}
            active={isActive({ kind: 'type', typeId: t.id })}
            onClick={() => pick({ kind: 'type', typeId: t.id })}
          />
        ))}
      </div>

      <div className="nav-section">
        <div className="nav-title">
          Tags
          <button className="link-btn small" onClick={onManageTags}>
            gérer
          </button>
        </div>
        {state.tags.length === 0 && <div className="nav-empty">Aucun tag</div>}
        {state.tags.map((t) => (
          <NavItem
            key={t.id}
            label={t.name}
            dot={t.color}
            count={state.entities.filter((e) => e.tagIds.includes(t.id)).length}
            active={isActive({ kind: 'tag', tagId: t.id })}
            onClick={() => pick({ kind: 'tag', tagId: t.id })}
          />
        ))}
      </div>

      {state.saved.length > 0 && (
        <div className="nav-section">
          <div className="nav-title">Recherches enregistrées</div>
          {state.saved.map((s) => (
            <NavItem
              key={s.id}
              label={s.name}
              icon="🔖"
              active={isActive({ kind: 'saved', id: s.id })}
              onClick={() => pick({ kind: 'saved', id: s.id })}
            />
          ))}
        </div>
      )}

      <div className="nav-section">
        <div className="nav-title">Histoire</div>
        {(
          [
            ['story', '✍️', 'Manuscrit'],
            ['kanban', '🗂', 'Tableau des scènes'],
            ['storyGraph', '🔀', "Graphe de l'histoire"],
            ['threads', '🧵', 'Fils narratifs'],
            ['knowledge', '🤫', 'Qui sait quoi']
          ] as const
        ).map(([kind, icon, label]) => (
          <button key={kind} className={`nav-item ${state.view.kind === kind ? 'active' : ''}`} onClick={() => ws.show({ kind })}>
            <span className="nav-icon">{icon}</span> {label}
          </button>
        ))}
      </div>

      <div className="nav-section">
        <div className="nav-title">Vues</div>
        <button className={`nav-item ${state.view.kind === 'timeline' ? 'active' : ''}`} onClick={() => ws.show({ kind: 'timeline' })}>
          <span className="nav-icon">⏳</span> Frise chronologique
        </button>
        <button className={`nav-item ${state.view.kind === 'calendar' ? 'active' : ''}`} onClick={() => ws.show({ kind: 'calendar' })}>
          <span className="nav-icon">📆</span> Calendrier
        </button>
        <button className={`nav-item ${state.view.kind === 'issues' ? 'active' : ''}`} onClick={() => ws.show({ kind: 'issues' })}>
          <span className="nav-icon">⚠</span> <span className="nav-label">Incohérences</span>
          {issueCount > 0 && <span className="nav-badge">{issueCount}</span>}
        </button>
        <button className={`nav-item ${state.view.kind === 'graph' ? 'active' : ''}`} onClick={() => ws.show({ kind: 'graph' })}>
          <span className="nav-icon">🕸️</span> Graphe des relations
        </button>
        <button className={`nav-item ${state.view.kind === 'family' ? 'active' : ''}`} onClick={() => ws.show({ kind: 'family' })}>
          <span className="nav-icon">🌳</span> Arbre généalogique
        </button>
      </div>

      <div className="sidebar-footer">
        <button className={`nav-item ${state.view.kind === 'tools' ? 'active' : ''}`} onClick={() => ws.show({ kind: 'tools' })}>
          <span className="nav-icon">🧰</span> Outils de création
        </button>
        <button className={`nav-item ${state.view.kind === 'ai' ? 'active' : ''}`} onClick={() => ws.show({ kind: 'ai' })}>
          <span className="nav-icon">✨</span> Assistant IA
        </button>
        <button className={`nav-item ${state.view.kind === 'search' ? 'active' : ''}`} onClick={() => ws.show({ kind: 'search' })}>
          <span className="nav-icon">🧭</span> Recherche avancée
        </button>
        <button className={`nav-item ${state.view.kind === 'types' ? 'active' : ''}`} onClick={() => ws.show({ kind: 'types' })}>
          <span className="nav-icon">🧩</span> Types de fiches
        </button>
        <button className="nav-item" onClick={() => exportCurrentProject()}>
          <span className="nav-icon">⬆</span> Exporter le projet
        </button>
      </div>
    </nav>
  )
}

function NavItem(props: {
  label: string
  icon?: string
  color?: string
  dot?: string
  count?: number
  active: boolean
  onClick: () => void
}) {
  return (
    <button className={`nav-item ${props.active ? 'active' : ''}`} onClick={props.onClick}>
      {props.icon && <span className="nav-icon">{props.icon}</span>}
      {props.dot && <span className="tag-dot" style={{ background: props.dot }} />}
      <span className="nav-label">{props.label}</span>
      {props.count !== undefined && <span className="nav-count">{props.count}</span>}
    </button>
  )
}

function EntityList({ state }: { state: WorkspaceState }) {
  const [quick, setQuick] = useState('')
  const [sort, setSort] = useState<'name' | 'recent'>('name')
  const [savedResults, setSavedResults] = useState<SearchResult[] | null>(null)
  const filter = state.filter

  // Les recherches enregistrées sont exécutées par le processus principal.
  useEffect(() => {
    if (filter.kind !== 'saved') {
      setSavedResults(null)
      return
    }
    const saved = state.saved.find((s) => s.id === filter.id)
    if (!saved) return
    api.search
      .run(saved.query)
      .then(setSavedResults)
      .catch((err) => ui.toast(errorMessage(err), 'error'))
  }, [filter, state.saved, state.entities])

  const { title, base, newType } = useMemo(() => {
    let title = 'Toutes les fiches'
    let base: EntitySummary[] = state.entities
    let newType: string | null = null
    if (filter.kind === 'free') {
      title = 'Fiches à classer'
      base = state.entities.filter((e) => !e.typeId)
    } else if (filter.kind === 'type') {
      const t = state.typeById.get(filter.typeId)
      title = t ? `${t.icon} ${t.name}` : 'Type'
      base = state.entities.filter((e) => e.typeId === filter.typeId)
      newType = filter.typeId
    } else if (filter.kind === 'tag') {
      title = `# ${state.tags.find((t) => t.id === filter.tagId)?.name ?? 'Tag'}`
      base = state.entities.filter((e) => e.tagIds.includes(filter.tagId))
    } else if (filter.kind === 'saved') {
      title = `🔖 ${state.saved.find((s) => s.id === filter.id)?.name ?? ''}`
      base = (savedResults ?? []).map((r) => state.entityById.get(r.entity.id) ?? r.entity)
    }
    return { title, base, newType }
  }, [filter, state, savedResults])

  const items = useMemo(() => {
    const list = quick.trim() ? matchEntities(base, quick, 500).map((m) => m.entity) : [...base]
    if (sort === 'recent') list.sort((a, b) => b.updatedAt - a.updatedAt)
    else if (!quick.trim()) list.sort((a, b) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' }))
    return list
  }, [base, quick, sort])

  const currentId = state.view.kind === 'entity' ? state.view.id : null

  return (
    <section className="entity-list">
      <header className="list-header">
        <div className="row space">
          <h2 className="list-title">{title}</h2>
          {filter.kind === 'saved' && (
            <button className="btn small ghost" onClick={() => ws.show({ kind: 'search', savedId: filter.id })}>
              Modifier
            </button>
          )}
          <button
            className="btn small primary"
            title="Nouvelle fiche (Ctrl+N)"
            onClick={() => promptNewEntity(newType ? (state.typeById.get(newType) ?? null) : null)}
          >
            + Nouvelle
          </button>
        </div>
        <div className="row gap">
          <input className="input small grow" placeholder="Filtrer…" value={quick} onChange={(e) => setQuick(e.target.value)} />
          <select className="input small" value={sort} onChange={(e) => setSort(e.target.value as 'name' | 'recent')}>
            <option value="name">A → Z</option>
            <option value="recent">Récentes</option>
          </select>
        </div>
      </header>
      <div className="list-items">
        {items.length === 0 && <div className="list-empty">Aucune fiche ici.</div>}
        {items.map((e) => {
          const look = typeLook(state, e.typeId)
          return (
            <button key={e.id} className={`list-item ${currentId === e.id ? 'active' : ''}`} onClick={() => ws.openEntity(e.id)}>
              <span className="avatar small" style={{ borderColor: look.color }}>
                {e.portrait ? <img src={assetUrl(e.portrait)} alt="" /> : look.icon}
              </span>
              <span className="list-item-text">
                <span className="list-item-name">{e.name}</span>
                {e.aliases.length > 0 && <span className="list-item-sub">{e.aliases.join(', ')}</span>}
              </span>
              <span className="tag-dots">
                {e.tagIds.slice(0, 4).map((id) => {
                  const t = state.tags.find((x) => x.id === id)
                  return t ? <span key={id} className="tag-dot" style={{ background: t.color }} title={t.name} /> : null
                })}
              </span>
            </button>
          )
        })}
      </div>
    </section>
  )
}

function Welcome({ state }: { state: WorkspaceState }) {
  const recent = useMemo(() => [...state.entities].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 8), [state.entities])
  return (
    <div className="welcome">
      <h1>{state.project?.name}</h1>
      {state.project?.description && <p className="muted">{state.project.description}</p>}
      <div className="quick-create">
        <button className="quick-card" onClick={() => promptNewEntity(null)}>
          <span className="big-icon">📝</span>
          <b>Fiche libre</b>
          <span className="muted small">Écrire sans se poser de question, on classera plus tard.</span>
        </button>
        {state.types.map((t) => (
          <button key={t.id} className="quick-card" style={{ borderTopColor: t.color }} onClick={() => promptNewEntity(t)}>
            <span className="big-icon">{t.icon}</span>
            <b>{t.name}</b>
          </button>
        ))}
      </div>
      {recent.length > 0 && (
        <>
          <h3>Modifiées récemment</h3>
          <div className="recent-list">
            {recent.map((e) => (
              <button key={e.id} className="chip" onClick={() => ws.openEntity(e.id)}>
                {typeLook(state, e.typeId).icon} {e.name}
              </button>
            ))}
          </div>
        </>
      )}
      <p className="muted small tips">
        Astuces : <kbd>Ctrl K</kbd> pour chercher, <kbd>Ctrl N</kbd> pour créer une fiche, tape <kbd>@</kbd> dans un texte pour lier une
        fiche, <kbd>Alt ←</kbd> pour revenir en arrière. Ajoute des relations depuis une fiche pour voir le graphe et l'arbre généalogique.
      </p>
    </div>
  )
}
