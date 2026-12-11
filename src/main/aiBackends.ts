import Anthropic, { type ClientOptions } from '@anthropic-ai/sdk'
import { AI_MODELS } from '@shared/ai'

// Connecteurs vers les fournisseurs d'IA. Chacun reçoit la même demande
// (consigne, messages, schéma JSON éventuel) et renvoie le texte de la réponse.

export interface CompleteRequest {
  system: string
  messages: { role: 'user' | 'assistant'; content: string }[]
  effort: 'low' | 'medium' | 'high'
  maxTokens: number
  /** Schéma JSON attendu (sorties structurées). */
  schema?: Record<string, unknown>
  /** Reçoit le texte au fur et à mesure. */
  onText?: (text: string) => void
  signal: AbortSignal
}

export interface Backend {
  complete(req: CompleteRequest): Promise<string>
  models(): Promise<string[]>
}

/** Erreur dont le message peut être montré tel quel à l'auteur. */
export class AiError extends Error {}

// ───────────── Claude (SDK Anthropic) ─────────────

/** Modèles qui acceptent un modèle de secours quand ils refusent une demande. */
const FALLBACK_MODELS = new Set(['claude-opus-5-5', 'claude-sonnet-5-5'])

function explainAnthropic(err: unknown): string {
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

export class AnthropicBackend implements Backend {
  constructor(private readonly o: { model: string; apiKey: string | null; baseURL?: string }) {}

  private client(): Anthropic {
    const options: ClientOptions = { maxRetries: 2 }
    if (this.o.apiKey) options.apiKey = this.o.apiKey
    if (this.o.baseURL) options.baseURL = this.o.baseURL
    // Sans clé enregistrée, le client cherche ANTHROPIC_API_KEY ou un profil `ant auth login`.
    return new Anthropic(options)
  }

  async complete(r: CompleteRequest): Promise<string> {
    const model = this.o.model
    try {
      const stream = this.client().beta.messages.stream(
        {
          model,
          max_tokens: r.maxTokens,
          system: r.system,
          messages: r.messages,
          thinking: { type: 'adaptive' },
          output_config: { effort: r.effort, ...(r.schema ? { format: { type: 'json_schema', schema: r.schema } } : {}) },
          // Si le modèle refuse la demande, l'API la confie à un autre modèle adapté.
          ...(FALLBACK_MODELS.has(model) ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {})
        },
        { signal: r.signal }
      )
      if (r.onText && !r.schema) stream.on('text', (t) => r.onText!(t))
      const msg = await stream.finalMessage()
      if (msg.stop_reason === 'refusal') throw new AiError('Le modèle a refusé de traiter cette demande.')
      if (msg.stop_reason === 'max_tokens' && r.schema) throw new AiError('La réponse était trop longue et a été coupée : réduisez le texte envoyé.')
      return msg.content.map((b) => (b.type === 'text' ? b.text : '')).join('')
    } catch (err) {
      if (err instanceof AiError) throw err
      throw new AiError(explainAnthropic(err))
    }
  }

  async models(): Promise<string[]> {
    return AI_MODELS.map((m) => m.id)
  }
}

// ───────────── API compatible OpenAI (GPT, Gemini, local, autres) ─────────────

/** Retire les réflexions <think>…</think> que certains modèles écrivent dans leur réponse. */
export function stripThink(raw: string): string {
  let out = raw.replace(/<think>[\s\S]*?<\/think>/g, '')
  const open = out.indexOf('<think>')
  if (open >= 0) out = out.slice(0, open)
  return out
}

/** Lit un objet JSON dans une réponse (avec ou sans bloc ```json, texte autour toléré). */
export function parseJsonLoose<T>(text: string): T {
  const clean = stripThink(text).trim()
  try {
    return JSON.parse(clean) as T
  } catch {
    const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(clean)?.[1]
    if (fenced) {
      try {
        return JSON.parse(fenced) as T
      } catch {
        /* on essaie autrement */
      }
    }
    const start = clean.indexOf('{')
    const end = clean.lastIndexOf('}')
    if (start >= 0 && end > start) return JSON.parse(clean.slice(start, end + 1)) as T
    throw new Error('pas de JSON')
  }
}

export class CompatBackend implements Backend {
  constructor(private readonly o: { baseURL: string; apiKey: string | null; model: string; local: boolean; gemini?: boolean }) {}

  private url(path: string): string {
    return `${this.o.baseURL.replace(/\/+$/, '')}${path}`
  }

  private headers(): Record<string, string> {
    const h: Record<string, string> = { 'content-type': 'application/json' }
    if (this.o.apiKey) h.authorization = `Bearer ${this.o.apiKey}`
    return h
  }

  private unreachable(err: unknown): AiError {
    if (err instanceof Error && err.name === 'AbortError') return new AiError('Demande annulée.')
    if (this.o.local) return new AiError(`Impossible de joindre le serveur local (${this.o.baseURL}) : vérifiez qu’Ollama ou LM Studio est lancé.`)
    let host = this.o.baseURL
    try {
      host = new URL(this.o.baseURL).host
    } catch {
      /* adresse invalide */
    }
    return new AiError(`Impossible de joindre ${host} : vérifiez l’adresse et la connexion Internet.`)
  }

  private async httpError(res: Response): Promise<AiError> {
    let detail = ''
    try {
      const body = (await res.json()) as unknown
      const first = Array.isArray(body) ? body[0] : body
      const e = (first as { error?: { message?: string } | string })?.error
      detail = typeof e === 'string' ? e : (e?.message ?? '')
    } catch {
      /* corps illisible */
    }
    const s = res.status
    if (s === 401 || s === 403) return new AiError(`Clé API refusée${detail ? ` (${detail})` : ''} : vérifiez-la dans les réglages de l’assistant.`)
    if (s === 404) return new AiError(`Modèle ou adresse introuvable${detail ? ` (${detail})` : ''} : vérifiez les réglages.`)
    if (s === 429) return new AiError(`Quota dépassé ou trop de demandes${detail ? ` (${detail})` : ''}.`)
    if (s >= 500) return new AiError(`Le service est indisponible (${s}) : réessayez plus tard.`)
    return new AiError(`Demande refusée (${s})${detail ? ` : ${detail}` : ''}`)
  }

  async complete(r: CompleteRequest): Promise<string> {
    // La consigne de format est aussi écrite en clair : tous les serveurs ne respectent pas response_format.
    const system = r.schema
      ? `${r.system}\n\nRéponds uniquement par un objet JSON valide, sans texte autour, conforme à ce schéma JSON :\n${JSON.stringify(r.schema)}`
      : r.system
    const body: Record<string, unknown> = {
      model: this.o.model,
      stream: true,
      messages: [{ role: 'system', content: system }, ...r.messages]
    }
    if (r.schema) body.response_format = { type: 'json_schema', json_schema: { name: 'reponse', schema: r.schema, strict: true } }

    let res: Response
    try {
      res = await fetch(this.url('/chat/completions'), { method: 'POST', headers: this.headers(), body: JSON.stringify(body), signal: r.signal })
      // Serveur qui ne connaît pas les sorties structurées : on réessaie sans (la consigne reste dans le texte).
      if (res.status === 400 && body.response_format) {
        await res.body?.cancel()
        delete body.response_format
        res = await fetch(this.url('/chat/completions'), { method: 'POST', headers: this.headers(), body: JSON.stringify(body), signal: r.signal })
      }
    } catch (err) {
      throw this.unreachable(err)
    }
    if (!res.ok) throw await this.httpError(res)
    if (!res.body) throw new AiError('Réponse vide du serveur.')

    let raw = ''
    let shown = 0
    let finish: string | null = null
    const emit = () => {
      if (!r.onText || r.schema) return
      let visible = stripThink(raw)
      // On garde en réserve un début de balise « <think> » encore incomplet.
      for (let k = 6; k > 0; k--) {
        if (visible.endsWith('<think>'.slice(0, k))) {
          visible = visible.slice(0, -k)
          break
        }
      }
      if (visible.length > shown) {
        r.onText(visible.slice(shown))
        shown = visible.length
      }
    }

    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop() ?? ''
        for (const line of lines) {
          const data = line.trim()
          if (!data.startsWith('data:')) continue
          const payload = data.slice(5).trim()
          if (payload === '[DONE]') continue
          let chunk: { choices?: { delta?: { content?: string | null }; finish_reason?: string | null }[]; error?: { message?: string } }
          try {
            chunk = JSON.parse(payload)
          } catch {
            continue
          }
          if (chunk.error) throw new AiError(`Erreur du service : ${chunk.error.message ?? 'inconnue'}`)
          const choice = chunk.choices?.[0]
          if (choice?.delta?.content) {
            raw += choice.delta.content
            emit()
          }
          if (choice?.finish_reason) finish = choice.finish_reason
        }
      }
    } catch (err) {
      if (err instanceof AiError) throw err
      throw this.unreachable(err)
    }
    if (finish === 'content_filter') throw new AiError('Le modèle a refusé de traiter cette demande.')
    if (finish === 'length' && r.schema) throw new AiError('La réponse était trop longue et a été coupée : réduisez le texte envoyé.')
    const text = stripThink(raw).trim()
    if (!text) throw new AiError('Le modèle n’a rien répondu.')
    return text
  }

  async models(): Promise<string[]> {
    let res: Response
    try {
      res = await fetch(this.url('/models'), { headers: this.headers() })
    } catch (err) {
      throw this.unreachable(err)
    }
    if (!res.ok) throw await this.httpError(res)
    const body = (await res.json()) as { data?: { id?: string }[]; models?: { name?: string }[] }
    const ids = (body.data ?? []).map((m) => m.id ?? '').concat((body.models ?? []).map((m) => m.name ?? ''))
    return [...new Set(ids.map((id) => id.replace(/^models\//, '')).filter(Boolean))].sort()
  }
}
