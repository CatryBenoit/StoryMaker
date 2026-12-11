import { useSyncExternalStore } from 'react'
import type { EntitySummary, EntityType, ProjectInfo, Relation, RelationType, SavedSearch, StoryNode, Tag, Track } from '@shared/types'
import { DEFAULT_CALENDAR, type Calendar, type WorldDate } from '@shared/calendar'
import { api } from './api'
import type { AiSuggestKind, AiTarget } from '@shared/ai'

export type ListFilter =
  | { kind: 'all' }
  | { kind: 'free' }
  | { kind: 'type'; typeId: string }
  | { kind: 'tag'; tagId: string }
  | { kind: 'saved'; id: string }

export type MainView =
  | { kind: 'none' }
  | { kind: 'entity'; id: string }
  | { kind: 'types'; typeId?: string }
  | { kind: 'search'; savedId?: string }
  | { kind: 'graph'; focusId?: string }
  | { kind: 'family'; focusId?: string }
  | { kind: 'timeline'; focusId?: string }
  | { kind: 'calendar' }
  | { kind: 'issues' }
  | { kind: 'story'; id?: string }
  | { kind: 'kanban' }
  | { kind: 'storyGraph' }
  | { kind: 'threads' }
  | { kind: 'knowledge' }
  | { kind: 'tools' }
  | { kind: 'ai'; tab?: AiTab; target?: AiTarget; suggest?: AiSuggestKind; run?: number }

export type AiTab = 'ask' | 'check' | 'ideas' | 'extract' | 'settings'

export interface WorkspaceState {
  project: ProjectInfo | null
  types: EntityType[]
  typeById: Map<string, EntityType>
  entities: EntitySummary[]
  entityById: Map<string, EntitySummary>
  tags: Tag[]
  saved: SavedSearch[]
  relationTypes: RelationType[]
  relationTypeById: Map<string, RelationType>
  /** Incrémenté à chaque modification de relation (pour recharger les vues). */
  relationsVersion: number
  calendar: Calendar
  tracks: Track[]
  /** Date choisie sur la frise : les fiches affichent leur état à cette date. */
  currentDate: WorldDate | null
  /** Manuscrit : tous les éléments (sans leur texte). */
  story: StoryNode[]
  storyById: Map<string, StoryNode>
  filter: ListFilter
  view: MainView
  history: MainView[]
}

const empty: WorkspaceState = {
  project: null,
  types: [],
  typeById: new Map(),
  entities: [],
  entityById: new Map(),
  tags: [],
  saved: [],
  relationTypes: [],
  relationTypeById: new Map(),
  relationsVersion: 0,
  calendar: DEFAULT_CALENDAR,
  tracks: [],
  currentDate: null,
  story: [],
  storyById: new Map(),
  filter: { kind: 'all' },
  view: { kind: 'none' },
  history: []
}

/**
 * État global de l'espace de travail. Les mentions @ s'y abonnent pour
 * afficher en direct le nom actuel des fiches.
 */
class WorkspaceStore {
  private state: WorkspaceState = empty
  private listeners = new Set<() => void>()

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  get = (): WorkspaceState => this.state

  private set(patch: Partial<WorkspaceState>): void {
    const next = { ...this.state, ...patch }
    if (patch.types) next.typeById = new Map(patch.types.map((t) => [t.id, t]))
    if (patch.relationTypes) next.relationTypeById = new Map(patch.relationTypes.map((t) => [t.id, t]))
    if (patch.entities) next.entityById = new Map(patch.entities.map((e) => [e.id, e]))
    if (patch.story) next.storyById = new Map(patch.story.map((n) => [n.id, n]))
    this.state = next
    this.listeners.forEach((l) => l())
  }

  async load(project: ProjectInfo): Promise<void> {
    const [types, entities, tags, saved, relationTypes, calendar, tracks, story] = await Promise.all([
      api.types.list(),
      api.entities.list(),
      api.tags.list(),
      api.search.listSaved(),
      api.relations.listTypes(),
      api.calendar.get(),
      api.timeline.tracks(),
      api.story.tree()
    ])
    this.set({ ...empty, project, types, entities, tags, saved, relationTypes, calendar, tracks, story })
  }

  reset(): void {
    this.set({ ...empty })
  }

  async reloadTypes(): Promise<void> {
    this.set({ types: await api.types.list() })
  }

  async reloadRelationTypes(): Promise<void> {
    this.set({ relationTypes: await api.relations.listTypes(), relationsVersion: this.state.relationsVersion + 1 })
  }

  setCalendar(calendar: Calendar): void {
    this.set({ calendar })
  }

  async reloadTracks(): Promise<void> {
    this.set({ tracks: await api.timeline.tracks() })
  }

  async reloadStory(): Promise<void> {
    this.set({ story: await api.story.tree() })
  }

  /** Met à jour un élément du manuscrit (titre, statut…) sans tout recharger. */
  upsertStory(node: StoryNode): void {
    const { content: _content, ...plain } = node as StoryNode & { content?: unknown }
    this.set({ story: [...this.state.story.filter((n) => n.id !== node.id), plain] })
  }

  openStory = (id?: string): void => this.show({ kind: 'story', id })

  setCurrentDate(currentDate: WorldDate | null): void {
    this.set({ currentDate })
  }

  relationsChanged(): void {
    this.set({ relationsVersion: this.state.relationsVersion + 1 })
  }

  async reloadTags(): Promise<void> {
    this.set({ tags: await api.tags.list() })
  }

  async reloadSaved(): Promise<void> {
    this.set({ saved: await api.search.listSaved() })
  }

  async reloadEntities(): Promise<void> {
    this.set({ entities: await api.entities.list() })
  }

  upsertEntity(e: EntitySummary): void {
    const summary: EntitySummary = {
      id: e.id,
      typeId: e.typeId,
      name: e.name,
      aliases: e.aliases,
      portrait: e.portrait,
      tagIds: e.tagIds,
      updatedAt: e.updatedAt
    }
    const list = this.state.entities.filter((x) => x.id !== e.id)
    list.push(summary)
    list.sort((a, b) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' }))
    this.set({ entities: list })
  }

  /** Mise à jour immédiate (avant l'enregistrement), pour que les mentions suivent la frappe. */
  patchEntity(id: string, patch: Partial<EntitySummary>): void {
    const cur = this.state.entityById.get(id)
    if (cur) this.upsertEntity({ ...cur, ...patch })
  }

  removeEntity(id: string): void {
    this.set({
      entities: this.state.entities.filter((e) => e.id !== id),
      history: this.state.history.filter((v) => !(v.kind === 'entity' && v.id === id)),
      view: this.state.view.kind === 'entity' && this.state.view.id === id ? { kind: 'none' } : this.state.view
    })
  }

  setFilter(filter: ListFilter): void {
    this.set({ filter })
  }

  show(view: MainView): void {
    const cur = this.state.view
    if (JSON.stringify(cur) === JSON.stringify(view)) return
    const history = cur.kind === 'none' ? this.state.history : [...this.state.history, cur].slice(-50)
    this.set({ view, history })
  }

  openEntity = (id: string): void => this.show({ kind: 'entity', id })

  back(): void {
    const history = [...this.state.history]
    const prev = history.pop()
    if (prev) this.set({ view: prev, history })
  }
}

export const ws = new WorkspaceStore()

export function useWorkspace(): WorkspaceState {
  return useSyncExternalStore(ws.subscribe, ws.get)
}

/** Nom affiché d'une mention : l'alias choisi s'il existe encore, sinon le nom actuel. */
export function displayName(e: EntitySummary | undefined, alias: string | null | undefined): string {
  if (!e) return alias || 'lien cassé'
  if (alias && e.aliases.includes(alias)) return alias
  return e.name
}

export const FREE_LOOK = { icon: '📝', color: '#9aa0a6', name: 'Fiche libre' }

export function typeLook(state: WorkspaceState, typeId: string | null): { icon: string; color: string; name: string } {
  if (!typeId) return FREE_LOOK
  return state.typeById.get(typeId) ?? FREE_LOOK
}

/** Recherche approximative sur le nom et les alias (insensible aux accents et à la casse). */
export function normalize(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

export interface NameMatch {
  entity: EntitySummary
  /** Alias qui a correspondu (null si c'est le nom). */
  alias: string | null
  score: number
}

export function matchEntities(entities: EntitySummary[], query: string, limit = 8, typeId?: string | null): NameMatch[] {
  const q = normalize(query.trim())
  const out: NameMatch[] = []
  for (const e of entities) {
    if (typeId && e.typeId !== typeId) continue
    if (!q) {
      out.push({ entity: e, alias: null, score: 0 })
      continue
    }
    const candidates: [string, string | null][] = [[e.name, null], ...e.aliases.map((a): [string, string] => [a, a])]
    let best: NameMatch | null = null
    for (const [label, alias] of candidates) {
      const n = normalize(label)
      const idx = n.indexOf(q)
      if (idx < 0) continue
      const wordStart = idx === 0 || /[\s'’-]/.test(n[idx - 1])
      const score = (idx === 0 ? 3 : wordStart ? 2 : 1) + (alias ? 0 : 0.5)
      if (!best || score > best.score) best = { entity: e, alias, score }
    }
    if (best) out.push(best)
  }
  if (!q) out.sort((a, b) => b.entity.updatedAt - a.entity.updatedAt)
  else out.sort((a, b) => b.score - a.score || a.entity.name.localeCompare(b.entity.name, 'fr'))
  return out.slice(0, limit)
}

/** Libellé d'une relation vue depuis la fiche `selfId`, et la fiche à l'autre bout. */
export function relationFromSide(r: Relation, type: RelationType | undefined, selfId: string): { label: string; otherId: string } {
  const outgoing = r.fromId === selfId
  const label = !type ? 'Relation' : outgoing || !type.inverseLabel ? type.label : type.inverseLabel
  return { label, otherId: outgoing ? r.toId : r.fromId }
}

/** « 250 → 300 », « depuis 250 », « jusqu'à 300 » ou chaîne vide. */
export function formatPeriod(start: number | null, end: number | null): string {
  if (start != null && end != null) return start === end ? `en ${start}` : `${start} → ${end}`
  if (start != null) return `depuis ${start}`
  if (end != null) return `jusqu'en ${end}`
  return ''
}
