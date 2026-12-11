import type Database from 'better-sqlite3'
import { randomUUID } from 'node:crypto'
import type {
  Issue,
  Knowledge,
  RichNode,
  Secret,
  StoryKind,
  StoryNode,
  StoryNodeFull,
  StoryPatch,
  StorySearchResult,
  Thread,
  ThreadBeat
} from '@shared/types'
import { asWorldDate, formatDate, toDay, type Calendar, type WorldDate } from '@shared/calendar'
import { STORY_TEMPLATES, childKind, countWords, knownAt, precedes, readingOrder } from '@shared/story'
import { extractMentions, toPlainText, type NameResolver } from './richtext'

interface NodeRow {
  id: string
  parent_id: string | null
  kind: StoryKind
  sort: number
  title: string
  summary: string
  status: StoryNode['status']
  content: string | null
  story_date: string | null
  location_id: string | null
  pov_id: string | null
  present: string
  word_goal: number | null
  words: number
  updated_at: number
}

const KINDS: StoryKind[] = ['book', 'part', 'chapter', 'scene', 'branch']
const now = () => Date.now()

function parse<T>(raw: string | null, fallback: T): T {
  if (raw == null) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

/**
 * Manuscrit d'un projet : arborescence Tome → … → Scène avec branches,
 * fils narratifs, secrets et connaissances des personnages.
 */
export class StoryStore {
  constructor(
    private readonly db: Database.Database,
    private readonly resolveName: NameResolver,
    private readonly calendar: () => Calendar,
    private readonly touch: () => void
  ) {}

  private toNode(r: NodeRow, mentions: string[]): StoryNode {
    return {
      id: r.id,
      parentId: r.parent_id,
      kind: r.kind,
      sort: r.sort,
      title: r.title,
      summary: r.summary,
      status: r.status,
      storyDate: asWorldDate(parse<unknown>(r.story_date, null)),
      locationId: r.location_id,
      povId: r.pov_id,
      present: parse<string[]>(r.present, []),
      wordGoal: r.word_goal,
      words: r.words,
      mentions,
      updatedAt: r.updated_at
    }
  }

  private mentionsBySource(): Map<string, string[]> {
    const map = new Map<string, string[]>()
    for (const r of this.db.prepare("SELECT DISTINCT source_id, target_id FROM mentions WHERE source_kind = 'story' AND via = 'text'").all() as {
      source_id: string
      target_id: string
    }[]) {
      const list = map.get(r.source_id) ?? []
      list.push(r.target_id)
      map.set(r.source_id, list)
    }
    return map
  }

  tree(): StoryNode[] {
    const m = this.mentionsBySource()
    return (this.db.prepare('SELECT * FROM story_nodes ORDER BY sort').all() as NodeRow[]).map((r) => this.toNode(r, m.get(r.id) ?? []))
  }

  private row(id: string): NodeRow | undefined {
    return this.db.prepare('SELECT * FROM story_nodes WHERE id = ?').get(id) as NodeRow | undefined
  }

  get(id: string): StoryNodeFull | null {
    const r = this.row(id)
    if (!r) return null
    const mentions = (
      this.db.prepare("SELECT DISTINCT target_id FROM mentions WHERE source_kind = 'story' AND source_id = ? AND via = 'text'").all(id) as {
        target_id: string
      }[]
    ).map((x) => x.target_id)
    return { ...this.toNode(r, mentions), content: parse<RichNode | null>(r.content, null) }
  }

  private siblings(parentId: string | null): NodeRow[] {
    return (
      parentId
        ? this.db.prepare('SELECT * FROM story_nodes WHERE parent_id = ? ORDER BY sort').all(parentId)
        : this.db.prepare('SELECT * FROM story_nodes WHERE parent_id IS NULL ORDER BY sort').all()
    ) as NodeRow[]
  }

  /** Renumérote les frères (0, 1, 2…) dans l'ordre donné. */
  private renumber(ids: string[]): void {
    const upd = this.db.prepare('UPDATE story_nodes SET sort = ? WHERE id = ?')
    ids.forEach((id, i) => upd.run(i, id))
  }

  private checkParent(parentId: string | null, kind: StoryKind): void {
    if (!KINDS.includes(kind)) throw new Error('Type d’élément inconnu')
    if (!parentId) return
    const p = this.row(parentId)
    if (!p) throw new Error('Élément parent introuvable')
    if (p.kind === 'scene') throw new Error('Une scène ne peut pas contenir d’autres éléments')
  }

  create(parentId: string | null, kind: StoryKind, title: string, afterId?: string | null): StoryNode {
    this.checkParent(parentId, kind)
    const id = randomUUID()
    const t = now()
    this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO story_nodes (id, parent_id, kind, sort, title, created_at, updated_at) VALUES (?, ?, ?, 0, ?, ?, ?)`
        )
        .run(id, parentId, kind, title.trim() || 'Sans titre', t, t)
      const ids = this.siblings(parentId)
        .map((r) => r.id)
        .filter((x) => x !== id)
      const at = afterId ? ids.indexOf(afterId) + 1 : ids.length
      ids.splice(at <= 0 && afterId ? ids.length : at, 0, id)
      this.renumber(ids)
      this.reindex(id)
    })()
    this.touch()
    return this.get(id)!
  }

  update(id: string, patch: StoryPatch): StoryNodeFull {
    const r = this.row(id)
    if (!r) throw new Error('Élément introuvable')
    const sets: string[] = ['updated_at = @updated_at']
    const v: Record<string, unknown> = { id, updated_at: now() }
    const set = (col: string, val: unknown) => {
      sets.push(`${col} = @${col}`)
      v[col] = val
    }
    if (patch.title !== undefined) set('title', patch.title.trim() || 'Sans titre')
    if (patch.summary !== undefined) set('summary', patch.summary)
    if (patch.status !== undefined) set('status', patch.status)
    if (patch.content !== undefined) set('content', patch.content ? JSON.stringify(patch.content) : null)
    if (patch.storyDate !== undefined) set('story_date', patch.storyDate ? JSON.stringify(patch.storyDate) : null)
    if (patch.locationId !== undefined) set('location_id', patch.locationId || null)
    if (patch.povId !== undefined) set('pov_id', patch.povId || null)
    if (patch.present !== undefined) set('present', JSON.stringify([...new Set(patch.present)]))
    if (patch.wordGoal !== undefined) set('word_goal', patch.wordGoal && patch.wordGoal > 0 ? Math.round(patch.wordGoal) : null)
    if (patch.kind !== undefined) {
      if (!KINDS.includes(patch.kind)) throw new Error('Type d’élément inconnu')
      if (patch.kind === 'scene' && (this.db.prepare('SELECT 1 FROM story_nodes WHERE parent_id = ? LIMIT 1').get(id) as unknown)) {
        throw new Error('Cet élément contient d’autres éléments : il ne peut pas devenir une scène.')
      }
      set('kind', patch.kind)
    }
    this.db.transaction(() => {
      this.db.prepare(`UPDATE story_nodes SET ${sets.join(', ')} WHERE id = @id`).run(v)
      this.reindex(id)
    })()
    this.touch()
    return this.get(id)!
  }

  /** Ids d'un élément et de tous ses descendants. */
  private subtree(id: string): string[] {
    const out = [id]
    for (let i = 0; i < out.length; i++) {
      for (const r of this.db.prepare('SELECT id FROM story_nodes WHERE parent_id = ?').all(out[i]) as { id: string }[]) out.push(r.id)
    }
    return out
  }

  move(id: string, parentId: string | null, index: number): void {
    const r = this.row(id)
    if (!r) throw new Error('Élément introuvable')
    this.checkParent(parentId, r.kind)
    if (parentId && this.subtree(id).includes(parentId)) throw new Error('Impossible de déplacer un élément dans lui-même')
    this.db.transaction(() => {
      this.db.prepare('UPDATE story_nodes SET parent_id = ? WHERE id = ?').run(parentId, id)
      const ids = this.siblings(parentId)
        .map((x) => x.id)
        .filter((x) => x !== id)
      ids.splice(Math.max(0, Math.min(index, ids.length)), 0, id)
      this.renumber(ids)
      if (r.parent_id !== parentId) this.renumber(this.siblings(r.parent_id).map((x) => x.id))
    })()
    this.touch()
  }

  remove(id: string): void {
    const ids = this.subtree(id)
    this.db.transaction(() => {
      const delM = this.db.prepare("DELETE FROM mentions WHERE source_kind = 'story' AND source_id = ?")
      const delF = this.db.prepare('DELETE FROM story_fts WHERE node_id = ?')
      for (const x of ids) {
        delM.run(x)
        delF.run(x)
      }
      this.db.prepare('DELETE FROM story_nodes WHERE id = ?').run(id)
    })()
    this.touch()
  }

  copy(id: string, parentId: string | null): StoryNode {
    const src = this.row(id)
    if (!src) throw new Error('Élément introuvable')
    this.checkParent(parentId, src.kind)
    let rootCopy = ''
    this.db.transaction(() => {
      const clone = (r: NodeRow, parent: string | null, sort: number): string => {
        const kids = this.siblings(r.id)
        const nid = randomUUID()
        const t = now()
        this.db
          .prepare(
            `INSERT INTO story_nodes (id, parent_id, kind, sort, title, summary, status, content, story_date, location_id, pov_id, present, word_goal, words, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(nid, parent, r.kind, sort, r.title, r.summary, r.status, r.content, r.story_date, r.location_id, r.pov_id, r.present, r.word_goal, r.words, t, t)
        this.reindex(nid)
        kids.forEach((c, i) => clone(c, nid, i))
        return nid
      }
      rootCopy = clone(src, parentId, this.siblings(parentId).length)
    })()
    this.touch()
    return this.get(rootCopy)!
  }

  branch(afterId: string, names: string[]): StoryNode[] {
    const after = this.row(afterId)
    if (!after) throw new Error('Élément introuvable')
    const clean = names.map((n) => n.trim()).filter(Boolean)
    if (clean.length < 2) throw new Error('Il faut au moins deux branches')
    const created: string[] = []
    this.db.transaction(() => {
      const sibs = this.siblings(after.parent_id)
      const pos = sibs.findIndex((s) => s.id === afterId)
      const following = sibs.slice(pos + 1)
      const t = now()
      for (const name of clean) {
        const id = randomUUID()
        this.db
          .prepare(`INSERT INTO story_nodes (id, parent_id, kind, sort, title, created_at, updated_at) VALUES (?, ?, 'branch', 0, ?, ?, ?)`)
          .run(id, after.parent_id, name, t, t)
        this.reindex(id)
        created.push(id)
      }
      // La suite actuelle continue dans la première branche.
      const mv = this.db.prepare('UPDATE story_nodes SET parent_id = ?, sort = ? WHERE id = ?')
      following.forEach((f, i) => mv.run(created[0], i, f.id))
      this.renumber([...sibs.slice(0, pos + 1).map((s) => s.id), ...created])
    })()
    this.touch()
    return created.map((id) => this.get(id)!)
  }

  applyTemplate(parentId: string | null, templateId: string): StoryNode[] {
    const tpl = STORY_TEMPLATES.find((t) => t.id === templateId)
    if (!tpl) throw new Error('Modèle inconnu')
    const parent = parentId ? this.row(parentId) : null
    if (parentId && !parent) throw new Error('Élément parent introuvable')
    const kind = childKind(parent?.kind ?? null)
    const out: StoryNode[] = []
    this.db.transaction(() => {
      for (const b of tpl.beats) {
        const n = this.create(parentId, kind, b.title)
        out.push(this.update(n.id, { summary: b.summary }))
      }
    })()
    return out
  }

  /** Index de recherche, nombre de mots et fiches citées d'un élément. */
  reindex(id: string): void {
    this.db.prepare('DELETE FROM story_fts WHERE node_id = ?').run(id)
    this.db.prepare("DELETE FROM mentions WHERE source_kind = 'story' AND source_id = ?").run(id)
    const r = this.row(id)
    if (!r) return
    const content = parse<RichNode | null>(r.content, null)
    const text = toPlainText(content, this.resolveName)
    this.db.prepare('UPDATE story_nodes SET words = ? WHERE id = ?').run(countWords(text), id)
    this.db.prepare('INSERT INTO story_fts (node_id, title, body) VALUES (?, ?, ?)').run(id, r.title, [r.summary, text].join('\n'))
    const ins = this.db.prepare("INSERT INTO mentions (source_kind, source_id, target_id, via, alias, excerpt) VALUES ('story', ?, ?, ?, ?, ?)")
    for (const m of extractMentions(content, this.resolveName)) ins.run(id, m.targetId, 'text', m.alias, m.excerpt)
    if (r.pov_id) ins.run(id, r.pov_id, 'field', null, 'Point de vue')
    if (r.location_id) ins.run(id, r.location_id, 'field', null, 'Lieu de la scène')
    for (const p of parse<string[]>(r.present, [])) if (p !== r.pov_id) ins.run(id, p, 'field', null, 'Présent dans la scène')
  }

  reindexAll(): void {
    const ids = this.db.prepare('SELECT id FROM story_nodes').all() as { id: string }[]
    this.db.transaction(() => ids.forEach((r) => this.reindex(r.id)))()
  }

  /** Sources « manuscrit » qui citent une fiche (pour réindexer après un renommage). */
  sourcesCiting(entityId: string): string[] {
    return (this.db.prepare("SELECT DISTINCT source_id FROM mentions WHERE target_id = ? AND source_kind = 'story'").all(entityId) as { source_id: string }[]).map(
      (r) => r.source_id
    )
  }

  search(text: string): StorySearchResult[] {
    const terms = text
      .trim()
      .split(/\s+/)
      .map((w) => w.replace(/"/g, ''))
      .filter(Boolean)
      .map((w) => `"${w}"*`)
    if (!terms.length) return []
    const rows = this.db
      .prepare(
        `SELECT node_id, snippet(story_fts, 2, char(1), char(2), '…', 14) AS snip
         FROM story_fts WHERE story_fts MATCH ? ORDER BY bm25(story_fts, 0, 10, 1) LIMIT 50`
      )
      .all(terms.join(' AND ')) as { node_id: string; snip: string }[]
    const nodes = new Map(this.tree().map((n) => [n.id, n]))
    return rows
      .map((r) => ({ node: nodes.get(r.node_id)!, snippet: r.snip && r.snip.includes('\u0001') ? r.snip : null }))
      .filter((r) => r.node)
  }

  // ───────────── Fils narratifs ─────────────

  threads(): Thread[] {
    return this.db.prepare('SELECT * FROM threads ORDER BY sort, name').all() as Thread[]
  }

  saveThread(t: Thread): Thread {
    const id = t.id || randomUUID()
    const sort = t.id ? t.sort : this.threads().length
    this.db
      .prepare(
        `INSERT INTO threads (id, name, kind, color, description, sort) VALUES (@id, @name, @kind, @color, @description, @sort)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, kind = excluded.kind, color = excluded.color, description = excluded.description, sort = excluded.sort`
      )
      .run({ ...t, id, sort, name: t.name.trim() || 'Fil sans nom' })
    this.touch()
    return { ...t, id, sort }
  }

  removeThread(id: string): void {
    this.db.prepare('DELETE FROM threads WHERE id = ?').run(id)
    this.touch()
  }

  beats(): ThreadBeat[] {
    return (this.db.prepare('SELECT * FROM thread_beats').all() as { id: string; thread_id: string; scene_id: string; kind: ThreadBeat['kind']; note: string }[]).map(
      (r) => ({ id: r.id, threadId: r.thread_id, sceneId: r.scene_id, kind: r.kind, note: r.note })
    )
  }

  saveBeat(b: ThreadBeat): ThreadBeat {
    const id = b.id || randomUUID()
    this.db
      .prepare(
        `INSERT INTO thread_beats (id, thread_id, scene_id, kind, note) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET thread_id = excluded.thread_id, scene_id = excluded.scene_id, kind = excluded.kind, note = excluded.note`
      )
      .run(id, b.threadId, b.sceneId, b.kind, b.note)
    this.touch()
    return { ...b, id }
  }

  removeBeat(id: string): void {
    this.db.prepare('DELETE FROM thread_beats WHERE id = ?').run(id)
    this.touch()
  }

  // ───────────── Secrets et connaissances ─────────────

  secrets(): Secret[] {
    return this.db.prepare('SELECT * FROM secrets ORDER BY sort, title').all() as Secret[]
  }

  saveSecret(s: Secret): Secret {
    const id = s.id || randomUUID()
    const sort = s.id ? s.sort : this.secrets().length
    this.db
      .prepare(
        `INSERT INTO secrets (id, title, description, sort) VALUES (@id, @title, @description, @sort)
         ON CONFLICT(id) DO UPDATE SET title = excluded.title, description = excluded.description, sort = excluded.sort`
      )
      .run({ ...s, id, sort, title: s.title.trim() || 'Secret' })
    this.touch()
    return { ...s, id, sort }
  }

  removeSecret(id: string): void {
    this.db.prepare('DELETE FROM secrets WHERE id = ?').run(id)
    this.touch()
  }

  knowledge(): Knowledge[] {
    return (
      this.db.prepare('SELECT * FROM knowledge').all() as {
        id: string
        secret_id: string
        entity_id: string
        scene_id: string
        kind: Knowledge['kind']
        note: string
      }[]
    ).map((r) => ({ id: r.id, secretId: r.secret_id, entityId: r.entity_id, sceneId: r.scene_id, kind: r.kind, note: r.note }))
  }

  saveKnowledge(k: Knowledge): Knowledge {
    const id = k.id || randomUUID()
    this.db
      .prepare(
        `INSERT INTO knowledge (id, secret_id, entity_id, scene_id, kind, note) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET secret_id = excluded.secret_id, entity_id = excluded.entity_id, scene_id = excluded.scene_id, kind = excluded.kind, note = excluded.note`
      )
      .run(id, k.secretId, k.entityId, k.sceneId, k.kind, k.note)
    this.touch()
    return { ...k, id }
  }

  removeKnowledge(id: string): void {
    this.db.prepare('DELETE FROM knowledge WHERE id = ?').run(id)
    this.touch()
  }

  // ───────────── Scènes datées et alertes ─────────────

  datedScenes(): { id: string; title: string; date: WorldDate; characters: string[] }[] {
    return this.tree()
      .filter((n) => n.kind === 'scene' && n.storyDate)
      .map((n) => ({ id: n.id, title: n.title, date: n.storyDate!, characters: [...new Set([...(n.povId ? [n.povId] : []), ...n.present])] }))
  }

  /**
   * Alertes du manuscrit : indice jamais résolu, personnage qui utilise un secret
   * avant de l'avoir appris, personnage mort ou pas encore né dans une scène datée.
   */
  issues(names: Map<string, string>, lives: Map<string, { birth: WorldDate | null; death: WorldDate | null }>): Issue[] {
    const out: Issue[] = []
    const nodes = this.tree()
    const order = readingOrder(nodes)
    const entry = new Map(order.map((e) => [e.node.id, e]))
    const title = (id: string) => `« ${entry.get(id)?.node.title ?? '?'} »`
    const n = (id: string) => `« ${names.get(id) ?? '?'} »`

    // Setup sans payoff (sur chaque chemin de lecture qui contient la mise en place).
    const beats = this.beats()
    for (const t of this.threads()) {
      const tb = beats.filter((b) => b.threadId === t.id && entry.has(b.sceneId))
      for (const setup of tb.filter((b) => b.kind === 'setup')) {
        const s = entry.get(setup.sceneId)!
        const resolved = tb.some((b) => {
          if (b.kind !== 'payoff') return false
          const p = entry.get(b.sceneId)!
          return p === s || precedes(s, p)
        })
        if (!resolved) {
          out.push({
            id: `setup:${setup.id}`,
            severity: 'warning',
            message: `Fil « ${t.name} » : la mise en place de la scène ${title(setup.sceneId)} n'est jamais résolue (aucun « payoff » après elle).`,
            entityIds: [],
            storyIds: [setup.sceneId]
          })
        }
      }
    }

    // Secret utilisé avant d'être appris.
    const knowledge = this.knowledge()
    const secrets = new Map(this.secrets().map((s) => [s.id, s]))
    for (const k of knowledge.filter((x) => x.kind === 'uses' && entry.has(x.sceneId))) {
      const known = knownAt(order, knowledge, k.entityId, k.sceneId)
      if (!known.has(k.secretId)) {
        out.push({
          id: `secret:${k.id}`,
          severity: 'error',
          message: `${n(k.entityId)} utilise le secret « ${secrets.get(k.secretId)?.title ?? '?'} » dans la scène ${title(k.sceneId)} sans l'avoir appris avant.`,
          entityIds: [k.entityId],
          storyIds: [k.sceneId]
        })
      }
    }

    // Personnage mort ou pas encore né dans une scène datée.
    const cal = this.calendar()
    for (const sc of this.datedScenes()) {
      for (const p of sc.characters) {
        const l = lives.get(p)
        if (l?.death && toDay(l.death, cal, 'end') < toDay(sc.date, cal, 'start')) {
          out.push({
            id: `scene-dead:${sc.id}:${p}`,
            severity: 'error',
            message: `${n(p)} apparaît dans la scène « ${sc.title} » (${formatDate(sc.date, cal)}) alors qu'il ou elle est mort(e) en ${formatDate(l.death, cal)}.`,
            entityIds: [p],
            storyIds: [sc.id]
          })
        }
        if (l?.birth && toDay(l.birth, cal, 'start') > toDay(sc.date, cal, 'end')) {
          out.push({
            id: `scene-unborn:${sc.id}:${p}`,
            severity: 'error',
            message: `${n(p)} apparaît dans la scène « ${sc.title} » (${formatDate(sc.date, cal)}) mais ne naît qu'en ${formatDate(l.birth, cal)}.`,
            entityIds: [p],
            storyIds: [sc.id]
          })
        }
      }
    }
    return out
  }
}
