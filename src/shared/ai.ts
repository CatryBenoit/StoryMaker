// Assistant IA (phase 6) : types partagés entre le processus principal et l'interface.

export interface AiModelInfo {
  id: string
  label: string
  note: string
}

/** Modèles proposés dans les réglages. Le premier est le modèle par défaut. */
export const AI_MODELS: AiModelInfo[] = [
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5', note: 'le plus fiable pour la cohérence et les idées' },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', note: 'plus rapide, deux fois moins cher' },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', note: 'très rapide et économique, moins fin' }
]
export const DEFAULT_AI_MODEL = AI_MODELS[0].id

export interface AiStatus {
  enabled: boolean
  model: string
  /** Une clé est enregistrée dans l'application. */
  hasSavedKey: boolean
  /** Fin de la clé enregistrée (pour la reconnaître), ex. « …x7Qa ». */
  keyHint: string | null
  /** Une clé est fournie par l'environnement (ANTHROPIC_API_KEY). */
  envKey: boolean
  /** La clé est chiffrée par le système (trousseau). Sinon elle est seulement brouillée sur le disque. */
  secureStorage: boolean
}

export interface AiSettingsPatch {
  enabled?: boolean
  model?: string
  /** Nouvelle clé ; null pour l'effacer. */
  apiKey?: string | null
}

export type AiResult<T> = { ok: true; value: T } | { ok: false; error: string }

export interface AiChatTurn {
  role: 'user' | 'assistant'
  text: string
}

export interface AiAnswer {
  /** Réponse ; les fiches citées sont écrites [[id]]. */
  text: string
  /** Fiches envoyées comme contexte. */
  entityIds: string[]
  /** Éléments du manuscrit envoyés comme contexte. */
  storyIds: string[]
}

/** Ce qu'on vérifie ou ce dont on parle : un élément du manuscrit ou une fiche. */
export interface AiTarget {
  kind: 'story' | 'entity'
  id: string
}

export type AiSeverity = 'error' | 'warning' | 'note'

export interface AiCheckIssue {
  severity: AiSeverity
  /** Passage concerné, cité tel quel (peut être vide). */
  quote: string
  problem: string
  /** Fiches en jeu. */
  entityIds: string[]
  suggestion: string
}

export interface AiCheckReport {
  issues: AiCheckIssue[]
  entityIds: string[]
  storyIds: string[]
}

export type AiSuggestKind = 'twist' | 'motivation' | 'description' | 'free'

export const AI_SUGGEST_LABEL: Record<AiSuggestKind, string> = {
  twist: 'Rebondissements',
  motivation: 'Motivations d’un personnage',
  description: 'Description d’un lieu',
  free: 'Demande libre'
}

export interface AiIdea {
  title: string
  /** Texte de l'idée ; les fiches citées sont écrites [[id]]. */
  text: string
}

export interface AiExtracted {
  name: string
  /** Type proposé (null = fiche libre). */
  typeId: string | null
  aliases: string[]
  summary: string
  /** Valeurs des champs simples du type. */
  fields: { key: string; value: string }[]
  /** Fiche existante qui correspond probablement (doublon). */
  existingId: string | null
  /** Pourquoi cette fiche (ou ce rapprochement). */
  note: string
}

/** Morceau de texte reçu pendant qu'une réponse s'écrit. */
export interface AiDelta {
  requestId: string
  text: string
}
