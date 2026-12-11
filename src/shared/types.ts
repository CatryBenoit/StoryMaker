// Types partagés entre le processus principal (Node) et l'interface (React).

/** Document TipTap / ProseMirror sérialisé en JSON. */
export interface RichNode {
  type: string
  text?: string
  attrs?: Record<string, unknown>
  marks?: { type: string; attrs?: Record<string, unknown> }[]
  content?: RichNode[]
}

export type FieldKind =
  | 'text'
  | 'longtext'
  | 'number'
  | 'date'
  | 'select'
  | 'checkbox'
  | 'link'
  | 'links'
  | 'image'

export interface FieldDef {
  /** Clé stable : ne change pas quand on renomme le champ. */
  key: string
  label: string
  kind: FieldKind
  /** Choix possibles pour `select`. */
  options?: string[]
  /** Type de fiche visé pour `link` / `links` (null = n'importe lequel). */
  targetTypeId?: string | null
  /** Regroupement visuel dans le formulaire. */
  section?: string
}

export interface EntityType {
  id: string
  name: string
  icon: string
  color: string
  fields: FieldDef[]
  builtin: boolean
  sort: number
}

export interface Tag {
  id: string
  name: string
  color: string
}

export type AssetKind = 'portrait' | 'gallery' | 'field'

export interface Asset {
  id: string
  entityId: string
  file: string
  kind: AssetKind
  caption: string
  sort: number
}

export interface EntitySummary {
  id: string
  /** null = fiche libre (pas encore classée). */
  typeId: string | null
  name: string
  aliases: string[]
  portrait: string | null
  tagIds: string[]
  updatedAt: number
}

export interface Entity extends EntitySummary {
  portraitAssetId: string | null
  content: RichNode | null
  fields: Record<string, unknown>
  gallery: Asset[]
  createdAt: number
}

export interface EntityPatch {
  name?: string
  aliases?: string[]
  typeId?: string | null
  content?: RichNode | null
  fields?: Record<string, unknown>
  portraitAssetId?: string | null
}

export interface Backlink {
  sourceId: string
  sourceName: string
  sourceTypeId: string | null
  /** 'text' = mention @ dans un texte ; 'field' = référencée par un champ lien. */
  via: 'text' | 'field'
  alias: string | null
  excerpt: string
}

export type FieldOp = 'eq' | 'contains' | 'gt' | 'lt' | 'empty' | 'notempty'

export interface FieldFilter {
  key: string
  op: FieldOp
  value?: string | number | boolean
}

export const FREE_TYPE = '__free__'

export interface SearchQuery {
  text?: string
  /** Identifiants de types ; FREE_TYPE pour les fiches libres. */
  typeIds?: string[]
  /** La fiche doit avoir TOUS ces tags. */
  tagIds?: string[]
  fieldFilters?: FieldFilter[]
  /** Fiches « vivantes » à cette année : naissance ≤ année et (pas de mort ou mort ≥ année). */
  aliveAt?: number
}

export interface SearchResult {
  entity: EntitySummary
  snippet: string | null
}

export interface SavedSearch {
  id: string
  name: string
  query: SearchQuery
}

export interface ProjectInfo {
  id: string
  name: string
  description: string
  createdAt: number
  updatedAt: number
  entityCount: number
}

export type ImportResult =
  | { status: 'ok'; project: ProjectInfo }
  | { status: 'conflict'; file: string; projectId: string; existingName: string; importedName: string }
  | { status: 'cancelled' }

export type ImportMode = 'replace' | 'copy'

/** Toutes les méthodes exposées à l'interface via IPC. */
export interface StoryApi {
  projects: {
    list(): Promise<ProjectInfo[]>
    create(name: string, description: string): Promise<ProjectInfo>
    open(id: string): Promise<ProjectInfo>
    close(): Promise<void>
    update(id: string, name: string, description: string): Promise<ProjectInfo>
    duplicate(id: string): Promise<ProjectInfo>
    trash(id: string): Promise<void>
    exportTo(id: string): Promise<string | null>
    importFrom(): Promise<ImportResult>
    resolveImport(file: string, mode: ImportMode): Promise<ImportResult>
  }
  types: {
    list(): Promise<EntityType[]>
    save(type: EntityType): Promise<EntityType>
    remove(id: string): Promise<void>
  }
  entities: {
    list(): Promise<EntitySummary[]>
    get(id: string): Promise<Entity | null>
    create(typeId: string | null, name: string): Promise<Entity>
    update(id: string, patch: EntityPatch): Promise<Entity>
    remove(id: string): Promise<void>
    backlinks(id: string): Promise<Backlink[]>
    setTags(id: string, tagIds: string[]): Promise<void>
  }
  tags: {
    list(): Promise<Tag[]>
    save(tag: Tag): Promise<Tag>
    remove(id: string): Promise<void>
  }
  search: {
    run(query: SearchQuery): Promise<SearchResult[]>
    listSaved(): Promise<SavedSearch[]>
    save(search: SavedSearch): Promise<SavedSearch>
    removeSaved(id: string): Promise<void>
  }
  assets: {
    pick(entityId: string, kind: AssetKind): Promise<Asset[]>
    addFromPaths(entityId: string, kind: AssetKind, paths: string[]): Promise<Asset[]>
    update(id: string, caption: string): Promise<void>
    reorder(entityId: string, ids: string[]): Promise<void>
    remove(id: string): Promise<void>
  }
}
