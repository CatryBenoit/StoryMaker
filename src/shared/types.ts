// Types partagés entre le processus principal (Node) et l'interface (React).

import type { Calendar, WorldDate } from './calendar'
import type { Question } from './questionnaires'
import type { AiAnswer, AiChatTurn, AiCheckReport, AiExtracted, AiIdea, AiResult, AiSettingsPatch, AiStatus, AiSuggestKind, AiTarget } from './ai'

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
  | 'steps'
  | 'track'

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
  /** La valeur peut changer selon la date (ex. allégeance, statut). */
  temporal?: boolean
}

/** Étape d'un arc ou d'une liste ordonnée (champ de type `steps`). */
export interface Step {
  id: string
  title: string
  /** Moment libre (« Chapitre 3 », « an 250 »…). */
  when: string
  note: string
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

/** Rôle d'un type de relation dans l'arbre généalogique. */
export type FamilyRole = 'parent' | 'spouse' | 'sibling'

export interface RelationType {
  id: string
  /** Libellé vu depuis la fiche « source » (ex. « Parent de »). */
  label: string
  /** Libellé vu depuis la fiche « cible » (ex. « Enfant de »). null = relation symétrique. */
  inverseLabel: string | null
  color: string
  family: FamilyRole | null
  builtin: boolean
  sort: number
}

export interface Relation {
  id: string
  typeId: string
  fromId: string
  toId: string
  /** Années de début et de fin (null = inconnue / toujours). */
  start: number | null
  end: number | null
  note: string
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

export interface Lifespan {
  id: string
  birth: WorldDate | null
  death: WorldDate | null
}

export type TrackKind = 'world' | 'story' | 'character' | 'custom'

/** Piste de la frise chronologique. */
export interface Track {
  id: string
  name: string
  color: string
  kind: TrackKind
  /** Pour une piste de personnage : la fiche suivie. */
  entityId: string | null
  sort: number
  hidden: boolean
}

/** Événement placé sur la frise (fiche de type Événement). */
export interface TimelineEvent {
  id: string
  name: string
  start: WorldDate | null
  end: WorldDate | null
  trackId: string | null
  parentId: string | null
  locationId: string | null
  participants: string[]
}

export interface TimelineData {
  events: TimelineEvent[]
  lives: Lifespan[]
  /** Scènes datées du manuscrit (affichées sur la piste de l'intrigue). */
  scenes: { id: string; title: string; date: WorldDate; characters: string[] }[]
}

/** Incohérence détectée dans le lore. */
export interface Issue {
  id: string
  severity: 'error' | 'warning'
  message: string
  entityIds: string[]
  /** Éléments du manuscrit concernés (scènes…). */
  storyIds?: string[]
}

// ───────────── Écriture (phase 4) ─────────────

/** Tome, partie, chapitre, scène, ou branche (version alternative de la suite). */
export type StoryKind = 'book' | 'part' | 'chapter' | 'scene' | 'branch'
export type SceneStatus = 'idea' | 'draft' | 'review' | 'done'

export interface StoryNode {
  id: string
  parentId: string | null
  kind: StoryKind
  sort: number
  title: string
  summary: string
  status: SceneStatus
  /** Date dans le monde où se passe la scène. */
  storyDate: WorldDate | null
  locationId: string | null
  /** Personnage dont on suit le point de vue. */
  povId: string | null
  /** Personnages présents. */
  present: string[]
  wordGoal: number | null
  words: number
  /** Fiches mentionnées avec @ dans le texte. */
  mentions: string[]
  updatedAt: number
}

export interface StoryNodeFull extends StoryNode {
  content: RichNode | null
}

export interface StoryPatch {
  title?: string
  summary?: string
  status?: SceneStatus
  content?: RichNode | null
  storyDate?: WorldDate | null
  locationId?: string | null
  povId?: string | null
  present?: string[]
  wordGoal?: number | null
  kind?: StoryKind
}

export interface StorySearchResult {
  node: StoryNode
  snippet: string | null
}

export type ThreadKind = 'subplot' | 'mystery' | 'clue'
export type BeatKind = 'setup' | 'development' | 'payoff'

/** Fil narratif : intrigue secondaire, mystère ou indice. */
export interface Thread {
  id: string
  name: string
  kind: ThreadKind
  color: string
  description: string
  sort: number
}

/** Moment d'un fil narratif dans une scène. */
export interface ThreadBeat {
  id: string
  threadId: string
  sceneId: string
  kind: BeatKind
  note: string
}

/** Information que les personnages peuvent connaître ou ignorer. */
export interface Secret {
  id: string
  title: string
  description: string
  sort: number
}

/** 'learns' = le personnage l'apprend dans la scène ; 'uses' = il agit ou parle en le sachant. */
export type KnowledgeKind = 'learns' | 'uses'

export interface Knowledge {
  id: string
  secretId: string
  entityId: string
  sceneId: string
  kind: KnowledgeKind
  note: string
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
  /** 'entity' = une fiche ; 'story' = un élément du manuscrit (scène, chapitre…). */
  sourceKind: 'entity' | 'story'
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
  value?: string | number | boolean | WorldDate
}

export const FREE_TYPE = '__free__'

export interface SearchQuery {
  text?: string
  /** Identifiants de types ; FREE_TYPE pour les fiches libres. */
  typeIds?: string[]
  /** La fiche doit avoir TOUS ces tags. */
  tagIds?: string[]
  fieldFilters?: FieldFilter[]
  /** Ancien filtre « vivant en l'année N » (conservé pour les recherches enregistrées). */
  aliveAt?: number
  /** Date à laquelle on évalue les champs qui évoluent dans le temps. */
  at?: WorldDate
  /** Avec `at` : seulement les fiches nées et pas encore mortes à cette date. */
  aliveOnly?: boolean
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
    /** Années de naissance et de mort (champs « birth » / « death ») de toutes les fiches qui en ont. */
    lifespans(): Promise<Lifespan[]>
  }
  relations: {
    listTypes(): Promise<RelationType[]>
    saveType(type: RelationType): Promise<RelationType>
    removeType(id: string): Promise<void>
    /** Toutes les relations du projet, ou seulement celles d'une fiche. */
    list(entityId?: string): Promise<Relation[]>
    save(relation: Relation): Promise<Relation>
    remove(id: string): Promise<void>
  }
  calendar: {
    get(): Promise<Calendar>
    save(calendar: Calendar): Promise<Calendar>
  }
  timeline: {
    tracks(): Promise<Track[]>
    saveTrack(track: Track): Promise<Track>
    removeTrack(id: string): Promise<void>
    data(): Promise<TimelineData>
    issues(): Promise<Issue[]>
  }
  story: {
    tree(): Promise<StoryNode[]>
    get(id: string): Promise<StoryNodeFull | null>
    /** Crée un élément dans `parentId` (null = racine), après `afterId` ou à la fin. */
    create(parentId: string | null, kind: StoryKind, title: string, afterId?: string | null): Promise<StoryNode>
    update(id: string, patch: StoryPatch): Promise<StoryNodeFull>
    /** Déplace un élément dans `parentId`, à la position `index` parmi ses frères. */
    move(id: string, parentId: string | null, index: number): Promise<void>
    remove(id: string): Promise<void>
    /** Copie un élément (et son contenu) dans un autre parent : sert à reprendre une scène d'une branche dans une autre. */
    copy(id: string, parentId: string | null): Promise<StoryNode>
    /** Sépare l'histoire en branches après `afterId` ; la suite actuelle passe dans la première branche. */
    branch(afterId: string, names: string[]): Promise<StoryNode[]>
    applyTemplate(parentId: string | null, templateId: string): Promise<StoryNode[]>
    search(text: string): Promise<StorySearchResult[]>
    threads(): Promise<Thread[]>
    saveThread(t: Thread): Promise<Thread>
    removeThread(id: string): Promise<void>
    beats(): Promise<ThreadBeat[]>
    saveBeat(b: ThreadBeat): Promise<ThreadBeat>
    removeBeat(id: string): Promise<void>
    secrets(): Promise<Secret[]>
    saveSecret(s: Secret): Promise<Secret>
    removeSecret(id: string): Promise<void>
    knowledge(): Promise<Knowledge[]>
    saveKnowledge(k: Knowledge): Promise<Knowledge>
    removeKnowledge(id: string): Promise<void>
    issues(): Promise<Issue[]>
  }
  ai: {
    status(): Promise<AiStatus>
    configure(patch: AiSettingsPatch): Promise<AiStatus>
    /** Petit appel pour vérifier la clé et le modèle. */
    test(): Promise<AiResult<string>>
    /** Modèles proposés par le fournisseur choisi. */
    models(): Promise<AiResult<string[]>>
    /** Question sur le lore ; le texte arrive aussi morceau par morceau (onAiDelta). */
    ask(question: string, history: AiChatTurn[], requestId?: string): Promise<AiResult<AiAnswer>>
    cancel(requestId: string): Promise<void>
    check(target: AiTarget): Promise<AiResult<AiCheckReport>>
    suggest(kind: AiSuggestKind, target: AiTarget | null, request: string): Promise<AiResult<AiIdea[]>>
    extract(text: string): Promise<AiResult<AiExtracted[]>>
  }
  tools: {
    /** Listes de questions personnalisées, par type de fiche. */
    questions(): Promise<Record<string, Question[]>>
    /** Enregistre la liste d'un type ; null = revenir à la liste fournie. */
    saveQuestions(typeId: string, list: Question[] | null): Promise<Record<string, Question[]>>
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
