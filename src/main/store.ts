import Database from 'better-sqlite3'
import { randomUUID } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, rmSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import type {
  Asset,
  AssetKind,
  Backlink,
  Entity,
  EntityPatch,
  EntitySummary,
  EntityType,
  FieldDef,
  FieldFilter,
  RichNode,
  SavedSearch,
  SearchQuery,
  SearchResult,
  Lifespan,
  Relation,
  RelationType,
  Step,
  Tag
} from '@shared/types'
import { FREE_TYPE } from '@shared/types'
import { migrate } from './schema'
import { extractMentions, toPlainText } from './richtext'

export const IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.svg', '.avif']

interface EntityRow {
  id: string
  type_id: string | null
  name: string
  aliases: string
  content: string | null
  fields: string
  portrait_asset_id: string | null
  created_at: number
  updated_at: number
}

interface AssetRow {
  id: string
  entity_id: string
  file: string
  kind: AssetKind
  caption: string
  sort: number
}

const now = (): number => Date.now()

function parseJson<T>(raw: string | null, fallback: T): T {
  if (raw == null) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

function toAsset(r: AssetRow): Asset {
  return { id: r.id, entityId: r.entity_id, file: r.file, kind: r.kind, caption: r.caption, sort: r.sort }
}

/**
 * Accès à un projet ouvert : la base SQLite et le dossier d'images.
 * Ne dépend pas d'Electron, pour pouvoir être testé seul.
 */
export class ProjectStore {
  readonly db: Database.Database

  constructor(
    readonly dir: string,
    options: { readonly?: boolean } = {}
  ) {
    this.db = new Database(join(dir, 'project.db'), { readonly: options.readonly ?? false })
    if (!options.readonly) {
      this.db.pragma('journal_mode = WAL')
      this.db.pragma('foreign_keys = ON')
      migrate(this.db)
      mkdirSync(this.assetsDir, { recursive: true })
    }
  }

  get assetsDir(): string {
    return join(this.dir, 'assets')
  }

  close(): void {
    this.db.close()
  }

  // ───────────── Métadonnées du projet ─────────────

  getMeta(key: string): string | null {
    const row = this.db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as { value: string } | undefined
    return row?.value ?? null
  }

  setMeta(key: string, value: string): void {
    this.db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value)
  }

  touch(): void {
    this.setMeta('updated_at', String(now()))
  }

  // ───────────── Types de fiches ─────────────

  listTypes(): EntityType[] {
    const rows = this.db.prepare('SELECT * FROM entity_types ORDER BY sort, name').all() as {
      id: string
      name: string
      icon: string
      color: string
      fields: string
      builtin: number
      sort: number
    }[]
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      icon: r.icon,
      color: r.color,
      fields: parseJson<FieldDef[]>(r.fields, []),
      builtin: r.builtin === 1,
      sort: r.sort
    }))
  }

  getType(id: string): EntityType | null {
    return this.listTypes().find((t) => t.id === id) ?? null
  }

  saveType(type: EntityType): EntityType {
    const id = type.id || randomUUID()
    const existing = this.db.prepare('SELECT builtin, sort FROM entity_types WHERE id = ?').get(id) as
      | { builtin: number; sort: number }
      | undefined
    const sort =
      existing?.sort ??
      ((this.db.prepare('SELECT COALESCE(MAX(sort), -1) + 1 AS s FROM entity_types').get() as { s: number }).s)
    this.db
      .prepare(
        `INSERT INTO entity_types (id, name, icon, color, fields, builtin, sort)
         VALUES (@id, @name, @icon, @color, @fields, @builtin, @sort)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, icon = excluded.icon,
           color = excluded.color, fields = excluded.fields`
      )
      .run({
        id,
        name: type.name.trim() || 'Sans nom',
        icon: type.icon || '📄',
        color: type.color || '#888888',
        fields: JSON.stringify(type.fields ?? []),
        builtin: existing?.builtin ?? 0,
        sort
      })
    this.reindexAllFieldLinks()
    this.touch()
    return this.getType(id)!
  }

  /** Supprime un type personnalisé. Ses fiches deviennent des fiches libres (leurs champs sont conservés). */
  removeType(id: string): void {
    const row = this.db.prepare('SELECT builtin FROM entity_types WHERE id = ?').get(id) as { builtin: number } | undefined
    if (!row) return
    if (row.builtin) throw new Error('Les types fournis ne peuvent pas être supprimés.')
    this.db.transaction(() => {
      this.db.prepare('UPDATE entities SET type_id = NULL WHERE type_id = ?').run(id)
      this.db.prepare('DELETE FROM entity_types WHERE id = ?').run(id)
    })()
    this.reindexAllFieldLinks()
    this.touch()
  }

  // ───────────── Fiches ─────────────

  private tagIdsByEntity(): Map<string, string[]> {
    const map = new Map<string, string[]>()
    for (const r of this.db.prepare('SELECT entity_id, tag_id FROM entity_tags').all() as {
      entity_id: string
      tag_id: string
    }[]) {
      const list = map.get(r.entity_id) ?? []
      list.push(r.tag_id)
      map.set(r.entity_id, list)
    }
    return map
  }

  private summaryFrom(r: EntityRow, tagIds: string[]): EntitySummary {
    let portrait: string | null = null
    if (r.portrait_asset_id) {
      const a = this.db.prepare('SELECT file FROM assets WHERE id = ?').get(r.portrait_asset_id) as { file: string } | undefined
      portrait = a?.file ?? null
    }
    return {
      id: r.id,
      typeId: r.type_id,
      name: r.name,
      aliases: parseJson<string[]>(r.aliases, []),
      portrait,
      tagIds,
      updatedAt: r.updated_at
    }
  }

  listEntities(): EntitySummary[] {
    const tags = this.tagIdsByEntity()
    const rows = this.db.prepare('SELECT * FROM entities ORDER BY name COLLATE NOCASE').all() as EntityRow[]
    return rows.map((r) => this.summaryFrom(r, tags.get(r.id) ?? []))
  }

  private row(id: string): EntityRow | undefined {
    return this.db.prepare('SELECT * FROM entities WHERE id = ?').get(id) as EntityRow | undefined
  }

  getEntity(id: string): Entity | null {
    const r = this.row(id)
    if (!r) return null
    const tagIds = (this.db.prepare('SELECT tag_id FROM entity_tags WHERE entity_id = ?').all(id) as { tag_id: string }[]).map(
      (t) => t.tag_id
    )
    const gallery = (
      this.db.prepare("SELECT * FROM assets WHERE entity_id = ? AND kind = 'gallery' ORDER BY sort, created_at").all(id) as AssetRow[]
    ).map(toAsset)
    return {
      ...this.summaryFrom(r, tagIds),
      portraitAssetId: r.portrait_asset_id,
      content: parseJson<RichNode | null>(r.content, null),
      fields: parseJson<Record<string, unknown>>(r.fields, {}),
      gallery,
      createdAt: r.created_at
    }
  }

  createEntity(typeId: string | null, name: string): Entity {
    const id = randomUUID()
    const t = now()
    const cleanType = typeId && typeId !== FREE_TYPE ? typeId : null
    this.db
      .prepare(
        `INSERT INTO entities (id, type_id, name, aliases, content, fields, created_at, updated_at)
         VALUES (?, ?, ?, '[]', NULL, '{}', ?, ?)`
      )
      .run(id, cleanType, name.trim() || 'Sans nom', t, t)
    this.reindex(id)
    this.touch()
    return this.getEntity(id)!
  }

  updateEntity(id: string, patch: EntityPatch): Entity {
    const before = this.row(id)
    if (!before) throw new Error('Fiche introuvable')
    const sets: string[] = []
    const values: Record<string, unknown> = { id, updated_at: now() }
    if (patch.name !== undefined) {
      sets.push('name = @name')
      values.name = patch.name.trim() || 'Sans nom'
    }
    if (patch.aliases !== undefined) {
      sets.push('aliases = @aliases')
      values.aliases = JSON.stringify(patch.aliases.map((a) => a.trim()).filter(Boolean))
    }
    if (patch.typeId !== undefined) {
      sets.push('type_id = @type_id')
      values.type_id = patch.typeId && patch.typeId !== FREE_TYPE ? patch.typeId : null
    }
    if (patch.content !== undefined) {
      sets.push('content = @content')
      values.content = patch.content ? JSON.stringify(patch.content) : null
    }
    if (patch.fields !== undefined) {
      sets.push('fields = @fields')
      values.fields = JSON.stringify(patch.fields)
    }
    if (patch.portraitAssetId !== undefined) {
      sets.push('portrait_asset_id = @portrait_asset_id')
      values.portrait_asset_id = patch.portraitAssetId
    }
    sets.push('updated_at = @updated_at')

    this.db.transaction(() => {
      this.db.prepare(`UPDATE entities SET ${sets.join(', ')} WHERE id = @id`).run(values)
      this.reindex(id)
      // Le nom a changé : les textes qui citent cette fiche doivent être réindexés
      // pour que la recherche trouve le nouveau nom.
      const nameChanged = patch.name !== undefined && values.name !== before.name
      if (nameChanged || patch.aliases !== undefined) {
        const sources = this.db
          .prepare("SELECT DISTINCT source_id FROM mentions WHERE target_id = ? AND source_kind = 'entity'")
          .all(id) as { source_id: string }[]
        for (const s of sources) if (s.source_id !== id) this.reindex(s.source_id)
      }
    })()
    this.touch()
    return this.getEntity(id)!
  }

  removeEntity(id: string): void {
    const files = (this.db.prepare('SELECT file FROM assets WHERE entity_id = ?').all(id) as { file: string }[]).map((f) => f.file)
    this.db.transaction(() => {
      this.db.prepare('DELETE FROM entities WHERE id = ?').run(id)
      this.db.prepare("DELETE FROM mentions WHERE source_kind = 'entity' AND source_id = ?").run(id)
      this.db.prepare('DELETE FROM entities_fts WHERE entity_id = ?').run(id)
    })()
    for (const f of files) rmSync(join(this.assetsDir, f), { force: true })
    this.touch()
  }

  /** Nom affiché d'une mention : l'alias choisi s'il existe encore, sinon le nom actuel. */
  resolveName = (id: string, alias: string | null): string => {
    const r = this.db.prepare('SELECT name, aliases FROM entities WHERE id = ?').get(id) as
      | { name: string; aliases: string }
      | undefined
    if (!r) return alias ?? '(lien cassé)'
    if (alias && parseJson<string[]>(r.aliases, []).includes(alias)) return alias
    return r.name
  }

  /** Recalcule l'index de recherche et les mentions sortantes d'une fiche. */
  reindex(id: string): void {
    const r = this.row(id)
    this.db.prepare('DELETE FROM entities_fts WHERE entity_id = ?').run(id)
    this.db.prepare("DELETE FROM mentions WHERE source_kind = 'entity' AND source_id = ?").run(id)
    if (!r) return

    const content = parseJson<RichNode | null>(r.content, null)
    const fields = parseJson<Record<string, unknown>>(r.fields, {})
    const type = r.type_id ? this.getType(r.type_id) : null

    // Texte des champs simples, pour qu'ils soient trouvés par la recherche.
    const fieldText: string[] = []
    for (const def of type?.fields ?? []) {
      const v = fields[def.key]
      if (typeof v === 'string' && (def.kind === 'text' || def.kind === 'longtext' || def.kind === 'select')) fieldText.push(v)
      if (typeof v === 'number') fieldText.push(String(v))
      if (def.kind === 'steps' && Array.isArray(v)) {
        for (const st of v as Step[]) fieldText.push([st.title, st.when, st.note].filter(Boolean).join(' '))
      }
    }
    const body = [toPlainText(content, this.resolveName), ...fieldText].join('\n')
    const aliases = parseJson<string[]>(r.aliases, []).join(' ')
    this.db.prepare('INSERT INTO entities_fts (entity_id, name, aliases, body) VALUES (?, ?, ?, ?)').run(id, r.name, aliases, body)

    const insert = this.db.prepare(
      "INSERT INTO mentions (source_kind, source_id, target_id, via, alias, excerpt) VALUES ('entity', ?, ?, ?, ?, ?)"
    )
    for (const m of extractMentions(content, this.resolveName)) {
      if (m.targetId !== id) insert.run(id, m.targetId, 'text', m.alias, m.excerpt)
    }
    for (const def of type?.fields ?? []) {
      if (def.kind !== 'link' && def.kind !== 'links') continue
      const v = fields[def.key]
      const targets = Array.isArray(v) ? v : typeof v === 'string' && v ? [v] : []
      for (const t of new Set(targets)) {
        if (typeof t === 'string' && t !== id) insert.run(id, t, 'field', null, `Champ « ${def.label} »`)
      }
    }
  }

  private reindexAllFieldLinks(): void {
    const ids = this.db.prepare('SELECT id FROM entities').all() as { id: string }[]
    this.db.transaction(() => ids.forEach((r) => this.reindex(r.id)))()
  }

  backlinks(id: string): Backlink[] {
    const rows = this.db
      .prepare(
        `SELECT m.source_id, m.via, m.alias, m.excerpt, e.name, e.type_id
         FROM mentions m JOIN entities e ON e.id = m.source_id
         WHERE m.target_id = ? AND m.source_kind = 'entity'
         ORDER BY e.name COLLATE NOCASE`
      )
      .all(id) as { source_id: string; via: 'text' | 'field'; alias: string | null; excerpt: string; name: string; type_id: string | null }[]
    return rows.map((r) => ({
      sourceId: r.source_id,
      sourceName: r.name,
      sourceTypeId: r.type_id,
      via: r.via,
      alias: r.alias,
      excerpt: r.excerpt
    }))
  }

  lifespans(): Lifespan[] {
    const rows = this.db
      .prepare(
        `SELECT id, json_extract(fields, '$.birth') AS birth, json_extract(fields, '$.death') AS death
         FROM entities WHERE birth IS NOT NULL OR death IS NOT NULL`
      )
      .all() as { id: string; birth: unknown; death: unknown }[]
    const num = (v: unknown) => (typeof v === 'number' ? v : null)
    return rows.map((r) => ({ id: r.id, birth: num(r.birth), death: num(r.death) }))
  }

  // ───────────── Relations ─────────────

  listRelationTypes(): RelationType[] {
    return (
      this.db.prepare('SELECT * FROM relation_types ORDER BY sort, label').all() as {
        id: string
        label: string
        inverse_label: string | null
        color: string
        family: string | null
        builtin: number
        sort: number
      }[]
    ).map((r) => ({
      id: r.id,
      label: r.label,
      inverseLabel: r.inverse_label || null,
      color: r.color,
      family: (r.family as RelationType['family']) || null,
      builtin: r.builtin === 1,
      sort: r.sort
    }))
  }

  saveRelationType(t: RelationType): RelationType {
    const id = t.id || randomUUID()
    const existing = this.db.prepare('SELECT builtin, family, sort FROM relation_types WHERE id = ?').get(id) as
      | { builtin: number; family: string | null; sort: number }
      | undefined
    const sort =
      existing?.sort ?? (this.db.prepare('SELECT COALESCE(MAX(sort), -1) + 1 AS s FROM relation_types').get() as { s: number }).s
    // Le rôle familial des types fournis ne change pas : l'arbre généalogique en dépend.
    const family = existing?.builtin ? existing.family : t.family
    this.db
      .prepare(
        `INSERT INTO relation_types (id, label, inverse_label, color, family, builtin, sort)
         VALUES (@id, @label, @inverse, @color, @family, @builtin, @sort)
         ON CONFLICT(id) DO UPDATE SET label = excluded.label, inverse_label = excluded.inverse_label,
           color = excluded.color, family = excluded.family`
      )
      .run({
        id,
        label: t.label.trim() || 'Relation',
        inverse: t.inverseLabel?.trim() || null,
        color: t.color || '#888888',
        family: family ?? null,
        builtin: existing?.builtin ?? 0,
        sort
      })
    this.touch()
    return this.listRelationTypes().find((r) => r.id === id)!
  }

  /** Supprime un type de relation personnalisé et toutes les relations de ce type. */
  removeRelationType(id: string): void {
    const row = this.db.prepare('SELECT builtin FROM relation_types WHERE id = ?').get(id) as { builtin: number } | undefined
    if (!row) return
    if (row.builtin) throw new Error('Les types de relations fournis ne peuvent pas être supprimés.')
    this.db.prepare('DELETE FROM relation_types WHERE id = ?').run(id)
    this.touch()
  }

  listRelations(entityId?: string): Relation[] {
    const rows = (
      entityId
        ? this.db.prepare('SELECT * FROM relations WHERE from_id = ? OR to_id = ? ORDER BY created_at').all(entityId, entityId)
        : this.db.prepare('SELECT * FROM relations ORDER BY created_at').all()
    ) as { id: string; type_id: string; from_id: string; to_id: string; start_year: number | null; end_year: number | null; note: string }[]
    return rows.map((r) => ({
      id: r.id,
      typeId: r.type_id,
      fromId: r.from_id,
      toId: r.to_id,
      start: r.start_year,
      end: r.end_year,
      note: r.note
    }))
  }

  saveRelation(rel: Relation): Relation {
    if (rel.fromId === rel.toId) throw new Error('Une fiche ne peut pas être en relation avec elle-même.')
    const type = this.listRelationTypes().find((t) => t.id === rel.typeId)
    if (!type) throw new Error('Type de relation inconnu.')
    if (!this.row(rel.fromId) || !this.row(rel.toId)) throw new Error('Fiche introuvable.')
    const id = rel.id || randomUUID()
    // Pas de doublon : même type, mêmes fiches (dans les deux sens si la relation est symétrique).
    const dup = this.db
      .prepare(
        `SELECT id FROM relations WHERE type_id = @type AND id != @id AND (
           (from_id = @from AND to_id = @to) OR (@sym = 1 AND from_id = @to AND to_id = @from))`
      )
      .get({ type: rel.typeId, id, from: rel.fromId, to: rel.toId, sym: type.inverseLabel ? 0 : 1 })
    if (dup) throw new Error('Cette relation existe déjà.')
    const num = (v: number | null) => (typeof v === 'number' && !Number.isNaN(v) ? Math.round(v) : null)
    this.db
      .prepare(
        `INSERT INTO relations (id, type_id, from_id, to_id, start_year, end_year, note, created_at)
         VALUES (@id, @type, @from, @to, @start, @end, @note, @now)
         ON CONFLICT(id) DO UPDATE SET type_id = excluded.type_id, from_id = excluded.from_id, to_id = excluded.to_id,
           start_year = excluded.start_year, end_year = excluded.end_year, note = excluded.note`
      )
      .run({ id, type: rel.typeId, from: rel.fromId, to: rel.toId, start: num(rel.start), end: num(rel.end), note: rel.note ?? '', now: now() })
    this.touch()
    return this.listRelations().find((r) => r.id === id)!
  }

  removeRelation(id: string): void {
    this.db.prepare('DELETE FROM relations WHERE id = ?').run(id)
    this.touch()
  }

  // ───────────── Tags ─────────────

  listTags(): Tag[] {
    return this.db.prepare('SELECT * FROM tags ORDER BY name COLLATE NOCASE').all() as Tag[]
  }

  saveTag(tag: Tag): Tag {
    const id = tag.id || randomUUID()
    this.db
      .prepare(
        `INSERT INTO tags (id, name, color) VALUES (@id, @name, @color)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, color = excluded.color`
      )
      .run({ id, name: tag.name.trim(), color: tag.color || '#888888' })
    this.touch()
    return { id, name: tag.name.trim(), color: tag.color || '#888888' }
  }

  removeTag(id: string): void {
    this.db.prepare('DELETE FROM tags WHERE id = ?').run(id)
    this.touch()
  }

  setEntityTags(entityId: string, tagIds: string[]): void {
    this.db.transaction(() => {
      this.db.prepare('DELETE FROM entity_tags WHERE entity_id = ?').run(entityId)
      const ins = this.db.prepare('INSERT OR IGNORE INTO entity_tags (entity_id, tag_id) VALUES (?, ?)')
      for (const t of tagIds) ins.run(entityId, t)
    })()
    this.touch()
  }

  // ───────────── Recherche ─────────────

  search(query: SearchQuery): SearchResult[] {
    const snippets = new Map<string, string | null>()
    let ids: Set<string> | null = null

    const text = query.text?.trim()
    if (text) {
      // Chaque mot devient une recherche par préfixe : « ald roi » trouve « Aldric le roi ».
      const terms = text
        .split(/\s+/)
        .map((w) => w.replace(/"/g, ''))
        .filter(Boolean)
        .map((w) => `"${w}"*`)
      if (terms.length) {
        const rows = this.db
          .prepare(
            // Les termes trouvés sont entourés des caractères \u0001 et \u0002 (absents d'un texte normal).
            `SELECT entity_id, snippet(entities_fts, 3, char(1), char(2), '…', 14) AS snip
             FROM entities_fts WHERE entities_fts MATCH ? ORDER BY bm25(entities_fts, 0, 10, 5, 1)`
          )
          .all(terms.join(' AND ')) as { entity_id: string; snip: string }[]
        ids = new Set(rows.map((r) => r.entity_id))
        for (const r of rows) snippets.set(r.entity_id, r.snip && r.snip.includes('\u0001') ? r.snip : null)
      }
    }

    const all = this.listEntities()
    const byId = new Map(all.map((e) => [e.id, e]))
    let candidates: EntitySummary[] = ids ? [...ids].map((id) => byId.get(id)).filter((e): e is EntitySummary => !!e) : all

    if (query.typeIds?.length) {
      const wanted = new Set(query.typeIds)
      candidates = candidates.filter((e) => wanted.has(e.typeId ?? FREE_TYPE))
    }
    if (query.tagIds?.length) {
      candidates = candidates.filter((e) => query.tagIds!.every((t) => e.tagIds.includes(t)))
    }
    if (typeof query.aliveAt === 'number' && !Number.isNaN(query.aliveAt)) {
      const year = query.aliveAt
      const fieldsOf = this.db.prepare('SELECT fields FROM entities WHERE id = ?')
      candidates = candidates.filter((e) => {
        const f = parseJson<Record<string, unknown>>((fieldsOf.get(e.id) as { fields: string }).fields, {})
        const birth = typeof f.birth === 'number' ? f.birth : null
        const death = typeof f.death === 'number' ? f.death : null
        return birth !== null && birth <= year && (death === null || death >= year)
      })
    }
    if (query.fieldFilters?.length) {
      const fieldsOf = this.db.prepare('SELECT fields FROM entities WHERE id = ?')
      candidates = candidates.filter((e) => {
        const fields = parseJson<Record<string, unknown>>((fieldsOf.get(e.id) as { fields: string }).fields, {})
        return query.fieldFilters!.every((f) => matchField(fields[f.key], f))
      })
    }
    return candidates.map((entity) => ({ entity, snippet: snippets.get(entity.id) ?? null }))
  }

  listSavedSearches(): SavedSearch[] {
    return (this.db.prepare('SELECT * FROM saved_searches ORDER BY name COLLATE NOCASE').all() as {
      id: string
      name: string
      query: string
    }[]).map((r) => ({ id: r.id, name: r.name, query: parseJson<SearchQuery>(r.query, {}) }))
  }

  saveSearch(s: SavedSearch): SavedSearch {
    const id = s.id || randomUUID()
    this.db
      .prepare(
        `INSERT INTO saved_searches (id, name, query) VALUES (?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, query = excluded.query`
      )
      .run(id, s.name.trim() || 'Recherche', JSON.stringify(s.query))
    this.touch()
    return { ...s, id }
  }

  removeSavedSearch(id: string): void {
    this.db.prepare('DELETE FROM saved_searches WHERE id = ?').run(id)
  }

  // ───────────── Images ─────────────

  addAssets(entityId: string, kind: AssetKind, paths: string[]): Asset[] {
    if (!this.row(entityId)) throw new Error('Fiche introuvable')
    const added: Asset[] = []
    let sort = (this.db.prepare('SELECT COALESCE(MAX(sort), -1) + 1 AS s FROM assets WHERE entity_id = ?').get(entityId) as { s: number }).s
    for (const p of paths) {
      const ext = extname(p).toLowerCase()
      if (!IMAGE_EXTENSIONS.includes(ext) || !existsSync(p)) continue
      const id = randomUUID()
      const file = `${id}${ext}`
      copyFileSync(p, join(this.assetsDir, file))
      const caption = kind === 'gallery' ? basename(p, ext) : ''
      this.db
        .prepare('INSERT INTO assets (id, entity_id, file, kind, caption, sort, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(id, entityId, file, kind, caption, sort++, now())
      added.push({ id, entityId, file, kind, caption, sort: sort - 1 })
    }
    if (kind === 'portrait' && added.length) {
      // Un seul portrait : on remplace l'ancien.
      const old = this.row(entityId)!.portrait_asset_id
      this.db.prepare('UPDATE entities SET portrait_asset_id = ?, updated_at = ? WHERE id = ?').run(added[0].id, now(), entityId)
      if (old) this.removeAsset(old)
    }
    this.touch()
    return added
  }

  updateAssetCaption(id: string, caption: string): void {
    this.db.prepare('UPDATE assets SET caption = ? WHERE id = ?').run(caption, id)
  }

  reorderAssets(entityId: string, ids: string[]): void {
    const upd = this.db.prepare('UPDATE assets SET sort = ? WHERE id = ? AND entity_id = ?')
    this.db.transaction(() => ids.forEach((id, i) => upd.run(i, id, entityId)))()
  }

  removeAsset(id: string): void {
    const a = this.db.prepare('SELECT file FROM assets WHERE id = ?').get(id) as { file: string } | undefined
    if (!a) return
    this.db.prepare('DELETE FROM assets WHERE id = ?').run(id)
    this.db.prepare('UPDATE entities SET portrait_asset_id = NULL WHERE portrait_asset_id = ?').run(id)
    rmSync(join(this.assetsDir, a.file), { force: true })
    this.touch()
  }

  countEntities(): number {
    return (this.db.prepare('SELECT COUNT(*) AS n FROM entities').get() as { n: number }).n
  }
}

function matchField(value: unknown, f: FieldFilter): boolean {
  const isEmpty = value == null || value === '' || (Array.isArray(value) && value.length === 0)
  if (f.op === 'empty') return isEmpty
  if (f.op === 'notempty') return !isEmpty
  if (isEmpty) return false
  const target = f.value
  if (Array.isArray(value)) {
    // Champ « liens multiples » : la fiche visée doit faire partie de la liste.
    return f.op === 'eq' || f.op === 'contains' ? value.includes(target) : false
  }
  if (f.op === 'gt' || f.op === 'lt') {
    const a = Number(value)
    const b = Number(target)
    if (Number.isNaN(a) || Number.isNaN(b)) return false
    return f.op === 'gt' ? a > b : a < b
  }
  const a = String(value).toLocaleLowerCase('fr')
  const b = String(target ?? '').toLocaleLowerCase('fr')
  return f.op === 'eq' ? a === b : a.includes(b)
}
