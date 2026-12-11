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

/** Fournisseurs d'IA possibles. Tous sauf Anthropic passent par une API compatible OpenAI. */
export type AiProvider = 'anthropic' | 'openai' | 'gemini' | 'local' | 'custom'

export interface AiProviderInfo {
  id: AiProvider
  label: string
  icon: string
  note: string
  /** Une clé est obligatoire. */
  needsKey: boolean
  /** Adresse de l'API par défaut (vide = à saisir). */
  baseURL: string
  /** L'adresse peut être modifiée dans les réglages. */
  editableURL: boolean
  keyPlaceholder: string
  /** Où obtenir une clé. */
  keyHelp: string
  modelPlaceholder: string
  /** Les données quittent l'ordinateur. */
  remote: boolean
}

export const AI_PROVIDERS: AiProviderInfo[] = [
  {
    id: 'anthropic',
    label: 'Claude (Anthropic)',
    icon: '✳️',
    note: 'Claude Opus, Sonnet ou Haiku',
    needsKey: true,
    baseURL: '',
    editableURL: false,
    keyPlaceholder: 'sk-ant-…',
    keyHelp: 'https://platform.claude.com/',
    modelPlaceholder: '',
    remote: true
  },
  {
    id: 'gemini',
    label: 'Gemini (Google)',
    icon: '♊',
    note: 'clé Google AI Studio',
    needsKey: true,
    baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai',
    editableURL: false,
    keyPlaceholder: 'AIza…',
    keyHelp: 'https://aistudio.google.com/apikey',
    modelPlaceholder: 'gemini-…',
    remote: true
  },
  {
    id: 'openai',
    label: 'GPT (OpenAI)',
    icon: '🌀',
    note: 'clé de la plateforme OpenAI',
    needsKey: true,
    baseURL: 'https://api.openai.com/v1',
    editableURL: false,
    keyPlaceholder: 'sk-…',
    keyHelp: 'https://platform.openai.com/api-keys',
    modelPlaceholder: 'gpt-…',
    remote: true
  },
  {
    id: 'local',
    label: 'Modèle local',
    icon: '💻',
    note: 'Ollama, LM Studio… : rien ne quitte l’ordinateur',
    needsKey: false,
    baseURL: 'http://localhost:11434/v1',
    editableURL: true,
    keyPlaceholder: '(facultative)',
    keyHelp: '',
    modelPlaceholder: 'llama3.1, qwen3, mistral…',
    remote: false
  },
  {
    id: 'custom',
    label: 'Autre service',
    icon: '🔑',
    note: 'Mistral, OpenRouter, DeepSeek… (API compatible OpenAI)',
    needsKey: false,
    baseURL: '',
    editableURL: true,
    keyPlaceholder: 'votre clé',
    keyHelp: '',
    modelPlaceholder: 'nom du modèle',
    remote: true
  }
]

export const providerInfo = (id: AiProvider): AiProviderInfo => AI_PROVIDERS.find((p) => p.id === id) ?? AI_PROVIDERS[0]

/** Adresses habituelles des serveurs locaux. */
export const LOCAL_PRESETS = [
  { label: 'Ollama', url: 'http://localhost:11434/v1' },
  { label: 'LM Studio', url: 'http://localhost:1234/v1' },
  { label: 'llama.cpp', url: 'http://localhost:8080/v1' }
]

export interface AiProviderStatus {
  model: string
  baseURL: string
  /** Une clé est enregistrée dans l'application. */
  hasSavedKey: boolean
  /** Fin de la clé enregistrée (pour la reconnaître), ex. « …x7Qa ». */
  keyHint: string | null
  /** Une clé est fournie par une variable d'environnement. */
  envKey: boolean
}

export interface AiStatus extends AiProviderStatus {
  enabled: boolean
  provider: AiProvider
  /** Réglages de chaque fournisseur (on garde la clé de chacun quand on change). */
  providers: Record<AiProvider, AiProviderStatus>
  /** La clé est chiffrée par le système (trousseau). Sinon elle est seulement brouillée sur le disque. */
  secureStorage: boolean
}

export interface AiSettingsPatch {
  enabled?: boolean
  provider?: AiProvider
  /** Les champs suivants s'appliquent au fournisseur choisi (celui du patch ou l'actuel). */
  model?: string
  baseURL?: string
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
