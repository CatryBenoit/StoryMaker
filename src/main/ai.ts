import Anthropic, { type ClientOptions } from '@anthropic-ai/sdk'
import type { BetaMessageParam } from '@anthropic-ai/sdk/resources/beta/messages'
import type { BetaMessageStream } from '@anthropic-ai/sdk/lib/BetaMessageStream'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import {
  AI_MODELS,
  DEFAULT_AI_MODEL,
  type AiAnswer,
  type AiChatTurn,
  type AiCheckIssue,
  type AiCheckReport,
  type AiExtracted,
  type AiIdea,
  type AiResult,
  type AiSettingsPatch,
  type AiStatus,
  type AiSuggestKind,
  type AiTarget
} from '@shared/ai'
import { FREE_TYPE } from '@shared/types'
import type { ProjectStore } from './store'
import { LoreContext } from './aiContext'

// Assistant IA : appels à l'API Claude depuis le processus principal.
// La clé ne quitte jamais ce processus, et rien n'est envoyé sans une action
// explicite de l'utilisateur (chaque méthode correspond à un bouton).

/** Chiffrement de la clé (le trousseau du système dans l'application, rien dans les tests). */
export interface KeyVault {
  secure(): boolean
  encrypt(plain: string): string
  decrypt(stored: string): string
}

interface Settings {
  enabled: boolean
  model: string
  key: string | null
}

/** Modèles qui acceptent un modèle de secours quand ils refusent une demande. */
const FALLBACK_MODELS = new Set(['claude-opus-5-5', 'claude-sonnet-5-5'])

type Effort = 'low' | 'medium' | 'high'

interface CallOptions {
  task: string
  messages: BetaMessageParam[]
  effort: Effort
  maxTokens: number
  /** Schéma JSON de la réponse (sorties structurées). */
  schema?: Record<string, unknown>
  requestId?: string
}

const BASE_SYSTEM = `Tu es l'assistant d'écriture intégré à StoryMaker, un logiciel où un auteur construit le lore de son monde (personnages, lieux, factions, événements, objets, systèmes…) et écrit son histoire. Tu réponds toujours en français.

Les fiches du projet sont désignées par un identifiant entre doubles crochets, par exemple « Aldric [[identifiant]] ». Quand tu parles d'une fiche fournie, écris son nom suivi de son identifiant exact entre doubles crochets. N'invente jamais d'identifiant et n'en mets pas aux éléments qui n'ont pas de fiche.

Le lore fourni par l'auteur fait foi. Distingue ce qui est établi dans les fiches de ce que tu proposes ou supposes. Si une information n'est pas dans le lore fourni, dis-le plutôt que de l'inventer.`

const ASK_TASK = `Tâche : répondre aux questions de l'auteur sur son monde et son histoire, à partir du lore fourni dans <lore>.
Réponds de façon claire et directe, en paragraphes courts ; utilise des listes à puces (« - ») quand c'est utile, et **gras** avec parcimonie. Pas de titres. Appuie chaque affirmation sur les fiches en les citant.`

const CHECK_TASK = `Tâche : vérifier la cohérence d'un passage ou d'une fiche avec le reste du lore.
Compare-le aux fiches (traits, liens, dates de naissance et de mort, âges), à la chronologie, à ce que chaque personnage sait à ce moment et aux scènes précédentes.
Signale seulement les contradictions réelles ou probables, pas le style, l'orthographe ni les choix d'écriture :
- error : contradiction nette avec le lore établi ;
- warning : contradiction probable ou invraisemblance ;
- note : point ambigu que l'auteur devrait vérifier.
Pour chaque problème, cite le passage concerné mot pour mot dans « quote » (vide s'il n'y en a pas), explique le problème en citant les fiches, donne les identifiants des fiches en jeu dans « entityIds » et propose une correction. Si tout est cohérent, renvoie une liste vide.`

const SUGGEST_TASK = `Tâche : proposer des idées à l'auteur, ancrées dans son lore (relations, secrets, fils narratifs, chronologie).
Chaque idée a un titre court et un texte de quelques phrases. Les idées doivent être variées entre elles, concrètes et utilisables telles quelles. Cite les fiches concernées.`

const SUGGEST_PROMPT: Record<AiSuggestKind, string> = {
  twist: 'Propose 5 rebondissements possibles pour la suite de l’histoire à partir de cet élément : surprenants mais préparés par ce qui est établi.',
  motivation:
    'Propose 4 motivations profondes possibles pour ce personnage (désir, peur, blessure, contradiction intérieure), cohérentes avec sa fiche, ses relations et ses actes, et dis comment chacune pourrait se montrer dans l’histoire.',
  description:
    'Écris 3 descriptions évocatrices de ce lieu, d’un paragraphe chacune et sous des angles différents (arrivée, atmosphère, détail révélateur), fidèles à la fiche et faisant appel à plusieurs sens.',
  free: 'Réponds à la demande de l’auteur par 3 à 6 idées.'
}

const EXTRACT_TASK = `Tâche : repérer dans un texte de l'auteur les éléments de lore qui méritent une fiche (personnages, lieux, factions, objets, événements, concepts…).
Pour chacun : son nom, le type le plus adapté parmi les types fournis, ses autres noms, un résumé de ce que le texte en dit (sans rien inventer), et les valeurs de champs que le texte permet de remplir (seulement les clés listées pour ce type).
Si l'élément correspond à une fiche existante de la liste fournie, mets son identifiant (sans crochets) dans « existingId », sinon une chaîne vide. N'extrais pas les éléments trop vagues ou cités en passant sans information.`

const ISSUES_SCHEMA = {
  type: 'object',
  properties: {
    issues: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          severity: { type: 'string', enum: ['error', 'warning', 'note'] },
          quote: { type: 'string' },
          problem: { type: 'string' },
          entityIds: { type: 'array', items: { type: 'string' } },
          suggestion: { type: 'string' }
        },
        required: ['severity', 'quote', 'problem', 'entityIds', 'suggestion'],
        additionalProperties: false
      }
    }
  },
  required: ['issues'],
  additionalProperties: false
}

const IDEAS_SCHEMA = {
  type: 'object',
  properties: {
    ideas: {
      type: 'array',
      items: {
        type: 'object',
        properties: { title: { type: 'string' }, text: { type: 'string' } },
        required: ['title', 'text'],
        additionalProperties: false
      }
    }
  },
  required: ['ideas'],
  additionalProperties: false
}

function extractSchema(typeIds: string[]): Record<string, unknown> {
  return {
    type: 'object',
    properties: {
      entities: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            typeId: { type: 'string', enum: typeIds },
            aliases: { type: 'array', items: { type: 'string' } },
            summary: { type: 'string' },
            fields: {
              type: 'array',
              items: {
                type: 'object',
                properties: { key: { type: 'string' }, value: { type: 'string' } },
                required: ['key', 'value'],
                additionalProperties: false
              }
            },
            existingId: { type: 'string' },
            note: { type: 'string' }
          },
          required: ['name', 'typeId', 'aliases', 'summary', 'fields', 'existingId', 'note'],
          additionalProperties: false
        }
      }
    },
    required: ['entities'],
    additionalProperties: false
  }
}

/** Message d'erreur compréhensible pour l'auteur. */
export function explainError(err: unknown): string {
  if (err instanceof Anthropic.AuthenticationError) return 'Clé API refusée : vérifiez-la dans les réglages de l’assistant.'
  if (err instanceof Anthropic.PermissionDeniedError) return 'Cette clé API n’a pas accès à ce modèle.'
  if (err instanceof Anthropic.NotFoundError) return 'Modèle introuvable : choisissez-en un autre dans les réglages.'
  if (err instanceof Anthropic.RateLimitError) return 'Trop de demandes pour le moment : réessayez dans un instant.'
  if (err instanceof Anthropic.BadRequestError) return `Demande refusée par l’API : ${err.message}`
  if (err instanceof Anthropic.InternalServerError) return 'Le service est surchargé ou indisponible : réessayez plus tard.'
  if (err instanceof Anthropic.APIUserAbortError) return 'Demande annulée.'
  if (err instanceof Anthropic.APIConnectionError) return 'Impossible de joindre l’API : vérifiez la connexion Internet.'
  if (err instanceof Anthropic.APIError) return `Erreur de l’API (${err.status ?? '?'}) : ${err.message}`
  const msg = err instanceof Error ? err.message : String(err)
  if (/api.?key|credential|auth/i.test(msg)) return 'Aucune clé API : ajoutez-en une dans les réglages de l’assistant.'
  return msg
}

export class AiService {
  private settings: Settings
  private readonly running = new Map<string, BetaMessageStream>()

  constructor(
    private readonly file: string,
    private readonly vault: KeyVault,
    private readonly opts: {
      /** Adresse de l'API (serveur de test). */
      baseURL?: string
      /** Reçoit le texte au fur et à mesure qu'il s'écrit. */
      onDelta?: (requestId: string, text: string) => void
    } = {}
  ) {
    this.settings = this.load()
  }

  private load(): Settings {
    const fallback: Settings = { enabled: false, model: DEFAULT_AI_MODEL, key: null }
    if (!existsSync(this.file)) return fallback
    try {
      const raw = JSON.parse(readFileSync(this.file, 'utf8')) as Partial<Settings>
      return {
        enabled: raw.enabled === true,
        model: typeof raw.model === 'string' && raw.model ? raw.model : DEFAULT_AI_MODEL,
        key: typeof raw.key === 'string' && raw.key ? raw.key : null
      }
    } catch {
      return fallback
    }
  }

  private save(): void {
    mkdirSync(dirname(this.file), { recursive: true })
    writeFileSync(this.file, JSON.stringify(this.settings, null, 2), { mode: 0o600 })
  }

  private savedKey(): string | null {
    if (!this.settings.key) return null
    try {
      return this.vault.decrypt(this.settings.key)
    } catch {
      return null
    }
  }

  status(): AiStatus {
    const key = this.savedKey()
    return {
      enabled: this.settings.enabled,
      model: this.settings.model,
      hasSavedKey: !!key,
      keyHint: key ? `…${key.slice(-4)}` : null,
      envKey: !!process.env.ANTHROPIC_API_KEY,
      secureStorage: this.vault.secure()
    }
  }

  configure(patch: AiSettingsPatch): AiStatus {
    if (typeof patch.enabled === 'boolean') this.settings.enabled = patch.enabled
    if (typeof patch.model === 'string' && patch.model.trim()) this.settings.model = patch.model.trim()
    if (patch.apiKey === null) this.settings.key = null
    else if (typeof patch.apiKey === 'string' && patch.apiKey.trim()) this.settings.key = this.vault.encrypt(patch.apiKey.trim())
    this.save()
    return this.status()
  }

  cancel(requestId: string): void {
    this.running.get(requestId)?.abort()
  }

  private client(): Anthropic {
    const options: ClientOptions = { maxRetries: 2 }
    const key = this.savedKey()
    if (key) options.apiKey = key
    if (this.opts.baseURL) options.baseURL = this.opts.baseURL
    // Sans clé enregistrée, le client cherche ANTHROPIC_API_KEY ou un profil `ant auth login`.
    return new Anthropic(options)
  }

  /** Un appel au modèle ; renvoie le texte de la réponse. */
  private async call(o: CallOptions): Promise<AiResult<string>> {
    if (!this.settings.enabled) return { ok: false, error: 'L’assistant IA est désactivé : activez-le dans ses réglages.' }
    const model = this.settings.model
    try {
      const stream = this.client().beta.messages.stream({
        model,
        max_tokens: o.maxTokens,
        system: `${BASE_SYSTEM}\n\n${o.task}`,
        messages: o.messages,
        thinking: { type: 'adaptive' },
        output_config: { effort: o.effort, ...(o.schema ? { format: { type: 'json_schema', schema: o.schema } } : {}) },
        // Si le modèle refuse la demande, l'API la confie à un autre modèle adapté.
        ...(FALLBACK_MODELS.has(model) ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {})
      })
      if (o.requestId) {
        this.running.set(o.requestId, stream)
        const id = o.requestId
        if (this.opts.onDelta && !o.schema) stream.on('text', (t) => this.opts.onDelta!(id, t))
      }
      const msg = await stream.finalMessage()
      if (msg.stop_reason === 'refusal') return { ok: false, error: 'Le modèle a refusé de traiter cette demande.' }
      const text = msg.content.map((b) => (b.type === 'text' ? b.text : '')).join('')
      if (msg.stop_reason === 'max_tokens' && o.schema) return { ok: false, error: 'La réponse était trop longue et a été coupée : réduisez le texte envoyé.' }
      return { ok: true, value: text }
    } catch (err) {
      return { ok: false, error: explainError(err) }
    } finally {
      if (o.requestId) this.running.delete(o.requestId)
    }
  }

  private async callJson<T>(o: CallOptions): Promise<AiResult<T>> {
    const res = await this.call(o)
    if (!res.ok) return res
    try {
      return { ok: true, value: JSON.parse(res.value) as T }
    } catch {
      return { ok: false, error: 'Réponse illisible du modèle : réessayez.' }
    }
  }

  /** Vérifie que la clé et le modèle fonctionnent. */
  async test(): Promise<AiResult<string>> {
    const res = await this.call({
      task: 'Tâche : test de connexion.',
      messages: [{ role: 'user', content: 'Réponds seulement « Connexion réussie ».' }],
      effort: 'low',
      maxTokens: 2000
    })
    if (!res.ok) return res
    const name = AI_MODELS.find((m) => m.id === this.settings.model)?.label ?? this.settings.model
    return { ok: true, value: `${name} : ${res.value.trim()}` }
  }

  // ───────────── Assistant ─────────────

  async ask(store: ProjectStore, question: string, history: AiChatTurn[], requestId?: string): Promise<AiResult<AiAnswer>> {
    const ctx = new LoreContext(store)
    // La recherche tient compte de la question précédente (« et son frère ? »).
    const lastUser = [...history].reverse().find((t) => t.role === 'user')?.text ?? ''
    const found = ctx.retrieve(`${question}\n${lastUser}`)
    const entities = ctx.describeMany(found.entityIds)
    const stories = found.storyIds.map((id) => store.story.get(id)).filter((n) => n != null)
    const lore = [
      `Vue d'ensemble des fiches du projet :\n${ctx.index()}`,
      ctx.calendarNote(),
      `Fiches détaillées :\n${entities.text || '(aucune fiche ne correspond)'}`,
      stories.length ? `Extraits du manuscrit :\n${stories.map((n) => ctx.describeStory(n)).join('\n\n')}` : ''
    ]
      .filter(Boolean)
      .join('\n\n')
    const messages: BetaMessageParam[] = history
      .filter((t) => t.text.trim())
      .map((t) => ({ role: t.role, content: t.text }))
    while (messages.length && messages[0].role !== 'user') messages.shift()
    messages.push({ role: 'user', content: `<lore>\n${lore}\n</lore>\n\nQuestion : ${question}` })
    const res = await this.call({ task: ASK_TASK, messages, effort: 'medium', maxTokens: 32000, requestId })
    if (!res.ok) return res
    return { ok: true, value: { text: res.value.trim(), entityIds: entities.ids, storyIds: stories.map((n) => n.id) } }
  }

  // ───────────── Cohérence ─────────────

  async check(store: ProjectStore, target: AiTarget): Promise<AiResult<AiCheckReport>> {
    const ctx = new LoreContext(store)
    let subject: string
    let entityIds: string[]
    let storyIds: string[] = []
    let extra = ''
    if (target.kind === 'story') {
      const nodes = ctx.subtree(target.id)
      if (!nodes.length) return { ok: false, error: 'Élément introuvable.' }
      storyIds = nodes.map((n) => n.id)
      subject = nodes.map((n) => ctx.describeStory(n)).join('\n\n')
      const cited = ctx.citedBy(storyIds)
      entityIds = [...new Set([...cited, ...cited.flatMap((id) => ctx.relatedIds(id))])]
      const sceneDate = nodes.find((n) => n.storyDate)?.storyDate ?? null
      const described = ctx.describeMany(entityIds, undefined, sceneDate)
      entityIds = described.ids
      const before = ctx.before(nodes[0].id)
      const scene = nodes.find((n) => n.kind === 'scene')
      const characters = [...new Set(nodes.flatMap((n) => [...n.present, ...(n.povId ? [n.povId] : [])]))]
      const knowledge = scene ? ctx.knowledgeAt(scene.id, characters) : ''
      const events = ctx.eventsOf(cited)
      extra = [
        `Fiches concernées :\n${described.text || '(aucune)'}`,
        events ? `Chronologie (événements liés) :\n${events}` : '',
        before ? `Scènes précédentes sur le chemin de lecture :\n${before}` : '',
        knowledge
      ]
        .filter(Boolean)
        .join('\n\n')
    } else {
      const e = store.getEntity(target.id)
      if (!e) return { ok: false, error: 'Fiche introuvable.' }
      subject = ctx.describeEntity(e)
      const related = ctx.relatedIds(e.id)
      const described = ctx.describeMany(related)
      entityIds = [e.id, ...described.ids]
      const events = ctx.eventsOf([e.id])
      const scenes = ctx.scenesCiting(e.id)
      extra = [
        `Fiches liées :\n${described.text || '(aucune)'}`,
        events ? `Chronologie (événements liés) :\n${events}` : '',
        scenes ? `Passages du manuscrit qui citent cette fiche :\n${scenes}` : ''
      ]
        .filter(Boolean)
        .join('\n\n')
    }
    const content = `${ctx.calendarNote()}\n\n<lore>\n${extra}\n</lore>\n\n<a_verifier>\n${subject}\n</a_verifier>\n\nVérifie la cohérence du contenu de <a_verifier> avec le lore.`
    const res = await this.callJson<{ issues: AiCheckIssue[] }>({
      task: CHECK_TASK,
      messages: [{ role: 'user', content }],
      effort: 'high',
      maxTokens: 32000,
      schema: ISSUES_SCHEMA
    })
    if (!res.ok) return res
    const known = new Set(store.listEntities().map((x) => x.id))
    const issues = (res.value.issues ?? []).map((i) => ({ ...i, entityIds: (i.entityIds ?? []).map(stripBrackets).filter((id) => known.has(id)) }))
    return { ok: true, value: { issues, entityIds, storyIds } }
  }

  // ───────────── Suggestions ─────────────

  async suggest(store: ProjectStore, kind: AiSuggestKind, target: AiTarget | null, request: string): Promise<AiResult<AiIdea[]>> {
    const ctx = new LoreContext(store)
    const parts: string[] = []
    let about = ''
    const must: string[] = []
    if (target?.kind === 'entity') {
      const e = store.getEntity(target.id)
      if (!e) return { ok: false, error: 'Fiche introuvable.' }
      about = `Fiche concernée :\n${ctx.describeEntity(e)}`
      must.push(e.id)
      const scenes = ctx.scenesCiting(e.id)
      if (scenes) parts.push(`Passages du manuscrit qui la citent :\n${scenes}`)
    } else if (target?.kind === 'story') {
      const nodes = ctx.subtree(target.id)
      if (!nodes.length) return { ok: false, error: 'Élément introuvable.' }
      about = `Élément du manuscrit concerné :\n${nodes.map((n) => ctx.describeStory(n)).join('\n\n')}`
      must.push(...ctx.citedBy(nodes.map((n) => n.id)))
      const before = ctx.before(nodes[0].id)
      if (before) parts.push(`Scènes précédentes :\n${before}`)
    }
    const found = ctx.retrieve(`${about}\n${request}`, { must })
    const described = ctx.describeMany(found.entityIds.filter((id) => !(target?.kind === 'entity' && id === target.id)))
    const threads = store.story.threads()
    const secrets = store.story.secrets()
    const lore = [
      `Vue d'ensemble des fiches :\n${ctx.index()}`,
      `Fiches utiles :\n${described.text || '(aucune)'}`,
      threads.length ? `Fils narratifs :\n${threads.map((t) => `- ${t.name}${t.description ? ` : ${t.description}` : ''}`).join('\n')}` : '',
      secrets.length ? `Secrets de l'histoire :\n${secrets.map((s) => `- ${s.title} : ${s.description}`).join('\n')}` : '',
      ...parts
    ]
      .filter(Boolean)
      .join('\n\n')
    const ask = [SUGGEST_PROMPT[kind], request.trim() ? `Précisions de l'auteur : ${request.trim()}` : ''].filter(Boolean).join('\n')
    const res = await this.callJson<{ ideas: AiIdea[] }>({
      task: SUGGEST_TASK,
      messages: [{ role: 'user', content: `<lore>\n${lore}\n</lore>\n\n${about}\n\n${ask}` }],
      effort: 'medium',
      maxTokens: 32000,
      schema: IDEAS_SCHEMA
    })
    if (!res.ok) return res
    return { ok: true, value: res.value.ideas ?? [] }
  }

  // ───────────── Extraction ─────────────

  async extract(store: ProjectStore, text: string): Promise<AiResult<AiExtracted[]>> {
    if (!text.trim()) return { ok: true, value: [] }
    const ctx = new LoreContext(store)
    const types = store.listTypes()
    const typeIds = [...types.map((t) => t.id), FREE_TYPE]
    const content = `Types de fiches disponibles (identifiant = nom ; champs remplissables) :\n${ctx.typeCatalog()}\n\nFiches existantes :\n${ctx.index()}\n\n<texte>\n${text}\n</texte>\n\nExtrais les éléments de lore du texte.`
    const res = await this.callJson<{ entities: (Omit<AiExtracted, 'typeId' | 'existingId'> & { typeId: string; existingId: string })[] }>({
      task: EXTRACT_TASK,
      messages: [{ role: 'user', content }],
      effort: 'medium',
      maxTokens: 32000,
      schema: extractSchema(typeIds)
    })
    if (!res.ok) return res
    const known = new Set(store.listEntities().map((e) => e.id))
    const typeById = new Map(types.map((t) => [t.id, t]))
    const out = (res.value.entities ?? []).map((x): AiExtracted => {
      const typeId = typeById.has(x.typeId) ? x.typeId : null
      const keys = new Set(
        (typeId ? typeById.get(typeId)!.fields : [])
          .filter((f) => f.kind === 'text' || f.kind === 'longtext' || f.kind === 'number' || f.kind === 'select')
          .map((f) => f.key)
      )
      const existing = stripBrackets(x.existingId ?? '')
      return {
        name: (x.name ?? '').trim(),
        typeId,
        aliases: (x.aliases ?? []).map((a) => a.trim()).filter(Boolean),
        summary: (x.summary ?? '').trim(),
        fields: (x.fields ?? []).filter((f) => keys.has(f.key) && f.value?.trim()),
        existingId: known.has(existing) ? existing : null,
        note: (x.note ?? '').trim()
      }
    })
    return { ok: true, value: out.filter((x) => x.name) }
  }
}

const stripBrackets = (s: string): string => s.replace(/^\[\[|\]\]$/g, '').trim()
