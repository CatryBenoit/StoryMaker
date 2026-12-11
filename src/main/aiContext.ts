import type { Entity, EntityType, RichNode, StoryNode, StoryNodeFull } from '@shared/types'
import { FREE_TYPE } from '@shared/types'
import { ageAt, asWorldDate, formatDate, isTemporal, type Calendar, type WorldDate } from '@shared/calendar'
import { questionsFor } from '@shared/questionnaires'
import { STORY_KIND_LABEL, knownAt, pathTo, readingOrder } from '@shared/story'
import type { ProjectStore } from './store'
import { toPlainText } from './richtext'

// Préparation du contexte envoyé à l'IA : on choisit les fiches et les scènes
// utiles, puis on les décrit en texte lisible. Les fiches sont repérées par
// leur identifiant entre doubles crochets ([[id]]) pour que l'IA puisse les citer.

/** Taille maximale (en caractères) des fiches et scènes ajoutées par la recherche. */
export const RETRIEVAL_BUDGET = 120_000

const STOP_WORDS = new Set(
  (
    'les des une est qui que quoi dont pour par avec sans dans sur sous elle elles ils lui leur leurs son ses sa mon mes ton tes nos vos ' +
    'cette ces cet aux du de la le un et ou où mais donc car pas plus très tout tous toute toutes comme quand quel quelle quels quelles ' +
    'est-ce fait faire être avoir était sont ont peut peux veux comment pourquoi combien entre vers chez aussi encore déjà alors ' +
    'the and what who why how'
  ).split(/\s+/)
)

export const fold = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** Mots utiles d'une question, pour la recherche plein texte. */
export function keywords(text: string): string[] {
  const words = fold(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w))
  return [...new Set(words)].slice(0, 24)
}

export class LoreContext {
  private readonly cal: Calendar
  private readonly types: Map<string, EntityType>
  private readonly names: Map<string, string>
  private readonly typeOf: Map<string, string | null>
  private nodes: StoryNode[] | null = null

  constructor(private readonly store: ProjectStore) {
    this.cal = store.calendar()
    this.types = new Map(store.listTypes().map((t) => [t.id, t]))
    const all = store.listEntities()
    this.names = new Map(all.map((e) => [e.id, e.name]))
    this.typeOf = new Map(all.map((e) => [e.id, e.typeId]))
  }

  private get storyNodes(): StoryNode[] {
    this.nodes ??= this.store.story.tree()
    return this.nodes
  }

  ref(id: string): string {
    const n = this.names.get(id)
    return n ? `${n} [[${id}]]` : '(fiche supprimée)'
  }

  typeName(typeId: string | null): string {
    return typeId ? (this.types.get(typeId)?.name ?? 'Fiche') : 'Fiche libre'
  }

  date(d: WorldDate | null | undefined): string {
    return d ? formatDate(d, this.cal) : ''
  }

  // ───────────── Vue d'ensemble ─────────────

  /** Toutes les fiches du projet, une ligne chacune, groupées par type. */
  index(limit = 600): string {
    const byType = new Map<string, string[]>()
    let count = 0
    for (const e of this.store.listEntities()) {
      if (count++ >= limit) break
      const label = this.typeName(e.typeId)
      const alias = e.aliases.length ? ` (alias : ${e.aliases.join(', ')})` : ''
      if (!byType.has(label)) byType.set(label, [])
      byType.get(label)!.push(`- ${e.name}${alias} [[${e.id}]]`)
    }
    const parts = [...byType].map(([label, lines]) => `${label} :\n${lines.join('\n')}`)
    const total = this.names.size
    if (total > limit) parts.push(`(… et ${total - limit} autres fiches)`)
    return parts.join('\n\n') || '(aucune fiche)'
  }

  calendarNote(): string {
    const months = this.cal.months.map((m) => m.name).join(', ')
    return `Les dates sont écrites dans le calendrier du monde (${this.cal.months.length} mois : ${months}).`
  }

  // ───────────── Fiches ─────────────

  private fieldValue(v: unknown, kind: string): string {
    if (v == null || v === '') return ''
    if (kind === 'link' && typeof v === 'string') return this.ref(v)
    if (kind === 'links' && Array.isArray(v)) return v.filter((x) => typeof x === 'string').map((x) => this.ref(x)).join(', ')
    if (kind === 'date') return this.date(asWorldDate(v))
    if (kind === 'checkbox') return v ? 'oui' : 'non'
    if (kind === 'steps' && Array.isArray(v)) {
      return v
        .map((s: { title?: string; when?: string; note?: string }) => [s.when, s.title, s.note].filter(Boolean).join(' — '))
        .filter(Boolean)
        .map((s) => `\n    • ${s}`)
        .join('')
    }
    if (kind === 'image' || kind === 'track') return ''
    return typeof v === 'string' || typeof v === 'number' ? String(v) : ''
  }

  /** Description complète d'une fiche (champs, relations, texte). */
  describeEntity(e: Entity, at: WorldDate | null = null): string {
    const type = e.typeId ? this.types.get(e.typeId) : null
    const lines = [`### ${e.name} — ${this.typeName(e.typeId)} [[${e.id}]]`]
    if (e.aliases.length) lines.push(`Alias : ${e.aliases.join(', ')}`)
    for (const def of type?.fields ?? []) {
      const raw = e.fields[def.key]
      if (isTemporal(raw)) {
        const first = this.fieldValue(raw.initial, def.kind)
        const changes = raw.changes
          .map((c) => `à partir de ${this.date(c.from)} : ${this.fieldValue(c.value, def.kind) || '(vide)'}`)
          .join(' ; ')
        if (first || changes) lines.push(`${def.label} : ${first || '(vide)'}${changes ? ` ; puis ${changes}` : ''}`)
        continue
      }
      const v = this.fieldValue(raw, def.kind)
      if (v) lines.push(`${def.label} : ${v}`)
    }
    const birth = asWorldDate(e.fields.birth)
    if (at && birth) {
      const death = asWorldDate(e.fields.death)
      const age = ageAt(birth, at, this.cal)
      if (age == null) lines.push(`À la date de la scène (${this.date(at)}) : pas encore né(e).`)
      else if (death && ageAt(death, at, this.cal) != null) lines.push(`À la date de la scène (${this.date(at)}) : déjà mort(e).`)
      else lines.push(`Âge à la date de la scène (${this.date(at)}) : ${age} ans.`)
    }
    const rel = this.relations(e.id)
    if (rel) lines.push(`Relations :\n${rel}`)
    const answers = e.fields._answers as Record<string, unknown> | undefined
    if (answers && typeof answers === 'object') {
      const qs = questionsFor(e.typeId, this.store.customQuestions())
      const qa = qs.filter((q) => typeof answers[q.id] === 'string' && (answers[q.id] as string).trim())
      if (qa.length) lines.push(`Questionnaire :\n${qa.map((q) => `- ${q.text} → ${String(answers[q.id]).trim()}`).join('\n')}`)
    }
    const lang = e.fields._language as { lexicon?: { word?: string; meaning?: string }[] } | undefined
    if (lang?.lexicon?.length) {
      lines.push(`Lexique : ${lang.lexicon.map((w) => `${w.word ?? ''} = ${w.meaning ?? ''}`).join(' ; ')}`)
    }
    const text = this.plain(e.content)
    if (text) lines.push(`Texte :\n${text}`)
    return lines.join('\n')
  }

  plain(doc: RichNode | null): string {
    // Les mentions deviennent « Nom [[id]] » pour que l'IA sache de qui on parle.
    return toPlainText(doc, (id, alias) => {
      const name = this.names.get(id)
      return name ? `${alias ?? name} [[${id}]]` : (alias ?? '?')
    })
  }

  relations(entityId: string): string {
    const types = new Map(this.store.listRelationTypes().map((t) => [t.id, t]))
    return this.store
      .listRelations(entityId)
      .map((r) => {
        const t = types.get(r.typeId)
        const outgoing = r.fromId === entityId
        const label = outgoing ? (t?.label ?? 'Lié à') : (t?.inverseLabel ?? t?.label ?? 'Lié à')
        const other = outgoing ? r.toId : r.fromId
        const span = r.start != null || r.end != null ? ` (${r.start ?? '?'} → ${r.end ?? '…'})` : ''
        return `- ${label} ${this.ref(other)}${span}${r.note ? ` — ${r.note}` : ''}`
      })
      .join('\n')
  }

  relatedIds(entityId: string): string[] {
    const out = new Set<string>()
    for (const r of this.store.listRelations(entityId)) out.add(r.fromId === entityId ? r.toId : r.fromId)
    const rows = this.store.db
      .prepare("SELECT target_id AS id FROM mentions WHERE source_kind = 'entity' AND source_id = ? UNION SELECT source_id FROM mentions WHERE source_kind = 'entity' AND target_id = ?")
      .all(entityId, entityId) as { id: string }[]
    for (const r of rows) out.add(r.id)
    out.delete(entityId)
    return [...out].filter((id) => this.names.has(id))
  }

  /** Événements de la chronologie auxquels participe une fiche (ou qui s'y passent). */
  eventsOf(ids: string[]): string {
    const wanted = new Set(ids)
    const events = this.store
      .timelineData()
      .events.filter((ev) => ev.participants.some((p) => wanted.has(p)) || (ev.locationId && wanted.has(ev.locationId)))
    return events
      .map((ev) => {
        const when = ev.start ? `${this.date(ev.start)}${ev.end ? ` → ${this.date(ev.end)}` : ''}` : 'date inconnue'
        const who = ev.participants.map((p) => this.ref(p)).join(', ')
        return `- ${when} : ${ev.name} [[${ev.id}]]${who ? ` — avec ${who}` : ''}${ev.locationId ? ` — à ${this.ref(ev.locationId)}` : ''}`
      })
      .join('\n')
  }

  // ───────────── Recherche ─────────────

  /** Fiches dont le nom ou un alias apparaît dans le texte. */
  namedIn(text: string): string[] {
    const hay = ` ${fold(text).replace(/[^\p{L}\p{N}]+/gu, ' ')} `
    const out: string[] = []
    for (const e of this.store.listEntities()) {
      const names = [e.name, ...e.aliases].map((n) => fold(n).replace(/[^\p{L}\p{N}]+/gu, ' ').trim()).filter((n) => n.length >= 2)
      if (names.some((n) => hay.includes(` ${n} `))) out.push(e.id)
    }
    return out
  }

  private fts(table: 'entities_fts' | 'story_fts', idCol: string, words: string[], limit: number): string[] {
    if (!words.length) return []
    const match = words.map((w) => `"${w.replace(/"/g, '')}"*`).join(' OR ')
    try {
      return (this.store.db.prepare(`SELECT ${idCol} AS id FROM ${table} WHERE ${table} MATCH ? ORDER BY rank LIMIT ?`).all(match, limit) as { id: string }[]).map(
        (r) => r.id
      )
    } catch {
      return []
    }
  }

  /**
   * Choisit les fiches et les scènes utiles pour répondre à un texte :
   * d'abord celles nommées, puis leurs proches, puis la recherche plein texte.
   */
  retrieve(text: string, opts: { entityLimit?: number; storyLimit?: number; must?: string[] } = {}): { entityIds: string[]; storyIds: string[] } {
    const words = keywords(text)
    const named = [...(opts.must ?? []), ...this.namedIn(text)]
    const neighbours = named.flatMap((id) => this.relatedIds(id))
    const found = this.fts('entities_fts', 'entity_id', words, opts.entityLimit ?? 15)
    const entityIds = [...new Set([...named, ...found, ...neighbours])].filter((id) => this.names.has(id))
    const storyIds = this.fts('story_fts', 'node_id', words, opts.storyLimit ?? 6)
    return { entityIds, storyIds }
  }

  /** Décrit des fiches dans la limite du budget ; renvoie le texte et les fiches retenues. */
  describeMany(ids: string[], budget = RETRIEVAL_BUDGET, at: WorldDate | null = null): { text: string; ids: string[] } {
    const parts: string[] = []
    const kept: string[] = []
    let size = 0
    for (const id of ids) {
      const e = this.store.getEntity(id)
      if (!e) continue
      const d = this.describeEntity(e, at)
      if (size + d.length > budget && kept.length) break
      parts.push(d)
      kept.push(id)
      size += d.length
    }
    return { text: parts.join('\n\n'), ids: kept }
  }

  // ───────────── Manuscrit ─────────────

  breadcrumb(id: string): string {
    const byId = new Map(this.storyNodes.map((n) => [n.id, n]))
    const parts: string[] = []
    for (let n = byId.get(id); n; n = n.parentId ? byId.get(n.parentId) : undefined) parts.unshift(n.title)
    return parts.join(' › ')
  }

  /** Un élément du manuscrit : métadonnées et texte complet. */
  describeStory(n: StoryNodeFull): string {
    const lines = [`## ${STORY_KIND_LABEL[n.kind]} « ${n.title} » (${this.breadcrumb(n.id)})`]
    if (n.storyDate) lines.push(`Date : ${this.date(n.storyDate)}`)
    if (n.locationId) lines.push(`Lieu : ${this.ref(n.locationId)}`)
    if (n.povId) lines.push(`Point de vue : ${this.ref(n.povId)}`)
    if (n.present.length) lines.push(`Présents : ${n.present.map((p) => this.ref(p)).join(', ')}`)
    if (n.summary.trim()) lines.push(`Résumé : ${n.summary.trim()}`)
    const text = this.plain(n.content)
    if (text) lines.push(`Texte :\n${text}`)
    return lines.join('\n')
  }

  /** L'élément et tous ses descendants, dans l'ordre de lecture. */
  subtree(id: string): StoryNodeFull[] {
    const ids = new Set([id])
    const out: StoryNodeFull[] = []
    for (const entry of readingOrder(this.storyNodes)) {
      const n = entry.node
      if (n.id === id || (n.parentId && ids.has(n.parentId))) {
        ids.add(n.id)
        const full = this.store.story.get(n.id)
        if (full) out.push(full)
      }
    }
    // Un élément de premier niveau n'a pas toujours d'entrée de lecture (ex. tome vide).
    if (!out.length) {
      const full = this.store.story.get(id)
      if (full) out.push(full)
    }
    return out
  }

  /** Résumés des scènes qui précèdent, sur le chemin de lecture (branches comprises). */
  before(id: string, limit = 20): string {
    const order = readingOrder(this.storyNodes)
    const first = order.find((e) => e.node.id === id) ?? null
    if (!first) return ''
    const path = pathTo(order, id).filter((e) => e.node.id !== id && e.node.kind === 'scene')
    return path
      .slice(-limit)
      .map((e) => `- « ${e.node.title} »${e.node.storyDate ? ` (${this.date(e.node.storyDate)})` : ''}${e.node.summary.trim() ? ` : ${e.node.summary.trim()}` : ''}`)
      .join('\n')
  }

  /** Fiches citées par des éléments du manuscrit (texte, lieu, point de vue, présents). */
  citedBy(storyIds: string[]): string[] {
    if (!storyIds.length) return []
    const q = this.store.db.prepare("SELECT DISTINCT target_id AS id FROM mentions WHERE source_kind = 'story' AND source_id = ?")
    const out = new Set<string>()
    for (const sid of storyIds) for (const r of q.all(sid) as { id: string }[]) out.add(r.id)
    return [...out].filter((id) => this.names.has(id))
  }

  /** Scènes et extraits qui citent une fiche. */
  scenesCiting(entityId: string): string {
    const rows = this.store.db
      .prepare("SELECT s.title, m.excerpt FROM mentions m JOIN story_nodes s ON s.id = m.source_id WHERE m.source_kind = 'story' AND m.target_id = ?")
      .all(entityId) as { title: string; excerpt: string }[]
    return rows.map((r) => `- « ${r.title} » : ${r.excerpt}`).join('\n')
  }

  /** Ce que les personnages savent (ou apprennent) au moment d'une scène. */
  knowledgeAt(sceneId: string, characterIds: string[]): string {
    const secrets = new Map(this.store.story.secrets().map((s) => [s.id, s]))
    if (!secrets.size) return ''
    const order = readingOrder(this.storyNodes)
    const all = this.store.story.knowledge()
    const lines: string[] = []
    for (const cid of characterIds) {
      const known = knownAt(order, all, cid, sceneId)
      const here = all.filter((k) => k.entityId === cid && k.sceneId === sceneId)
      const ignores = [...secrets.values()].filter((s) => !known.has(s.id))
      const say: string[] = []
      if (known.size) say.push(`sait déjà : ${[...known.keys()].map((s) => `« ${secrets.get(s)?.title ?? '?'} »`).join(', ')}`)
      if (here.length) say.push(`dans cette scène : ${here.map((k) => `${k.kind === 'learns' ? 'apprend' : 'utilise'} « ${secrets.get(k.secretId)?.title ?? '?'} »`).join(', ')}`)
      if (ignores.length) say.push(`ignore : ${ignores.map((s) => `« ${s.title} »`).join(', ')}`)
      lines.push(`- ${this.ref(cid)} ${say.join(' ; ')}`)
    }
    const defs = [...secrets.values()].map((s) => `- « ${s.title} » : ${s.description}`).join('\n')
    return `Secrets de l'histoire :\n${defs}\n\nQui sait quoi à ce moment :\n${lines.join('\n')}`
  }

  isCharacter(id: string): boolean {
    return this.typeOf.get(id) === 'character'
  }

  /** Type d'une fiche (pour l'interface et les suggestions). */
  typeIdOf(id: string): string | null {
    return this.typeOf.get(id) ?? null
  }

  /** Les types de fiches et leurs champs simples, pour l'extraction. */
  typeCatalog(): string {
    const lines: string[] = []
    for (const t of this.types.values()) {
      const fields = t.fields
        .filter((f) => f.kind === 'text' || f.kind === 'longtext' || f.kind === 'number' || f.kind === 'select')
        .map((f) => `${f.key} (${f.label}${f.kind === 'select' && f.options?.length ? ` : ${f.options.join(' / ')}` : ''})`)
      lines.push(`- ${t.id} = ${t.name}${fields.length ? ` ; champs : ${fields.join(', ')}` : ''}`)
    }
    lines.push(`- ${FREE_TYPE} = fiche libre (aucun type ne convient)`)
    return lines.join('\n')
  }
}
