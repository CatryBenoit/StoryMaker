import { Fragment, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import {
  AI_MODELS,
  AI_PROVIDERS,
  LOCAL_PRESETS,
  providerInfo,
  AI_SUGGEST_LABEL,
  type AiChatTurn,
  type AiCheckReport,
  type AiExtracted,
  type AiIdea,
  type AiStatus,
  type AiSuggestKind,
  type AiTarget
} from '@shared/ai'
import type { EntitySummary, RichNode } from '@shared/types'
import { STORY_KIND_ICON, readingOrder } from '@shared/story'
import { api, errorMessage, onAiDelta } from '../api'
import { typeLook, useWorkspace, ws, type AiTab, type WorkspaceState } from '../state'
import { ui } from './Dialogs'
import { EntityChip, EntityPicker } from './EntityPicker'
import { StoryChip } from './StoryBoards'

// ───────────── État partagé : réglages de l'assistant ─────────────

let status: AiStatus | null = null
const listeners = new Set<() => void>()

export async function refreshAiStatus(): Promise<AiStatus> {
  status = await api.ai.status()
  listeners.forEach((l) => l())
  return status
}

/** Réglages de l'assistant (null tant qu'ils ne sont pas chargés). */
export function useAiStatus(): AiStatus | null {
  const s = useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    () => status
  )
  useEffect(() => {
    if (!status) refreshAiStatus().catch(() => undefined)
  }, [])
  return s
}

/** Ouvre l'assistant sur une tâche (bouton d'un éditeur). */
export function openAi(tab: AiTab, target?: AiTarget, suggest?: AiSuggestKind): void {
  ws.show({ kind: 'ai', tab, target, suggest, run: Date.now() })
}

/** Boutons d'IA affichés dans les éditeurs de fiche et de scène (si l'assistant est activé). */
export function AiButtons({ target, suggest }: { target: AiTarget; suggest?: AiSuggestKind }) {
  const st = useAiStatus()
  if (!st?.enabled) return null
  return (
    <>
      <button className="btn small ghost" onClick={() => openAi('check', target)} title="Comparer avec les fiches et la chronologie (envoie le texte à l'IA)">
        🔎 Vérifier la cohérence
      </button>
      {suggest && (
        <button className="btn small ghost" onClick={() => openAi('ideas', target, suggest)} title="Demander des idées à l'IA">
          💡 {AI_SUGGEST_LABEL[suggest]}
        </button>
      )}
    </>
  )
}

// ───────────── Texte de l'IA : citations [[id]] → pastilles ─────────────

type Segment = { text: string } | { id: string; label: string | null }

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/**
 * Découpe un texte en morceaux et citations. « Aldric [[id]] » devient une seule
 * citation : le nom écrit avant l'identifiant est absorbé par la pastille.
 */
export function splitCitations(raw: string, byId: Map<string, EntitySummary>): Segment[] {
  // Les petits modèles écrivent parfois « [Aldric [[id]]] » : on retire les crochets en trop.
  const text = raw.replace(/\[([^[\]\n]{0,80}?\s?\[\[[^\]\s]+\]\])\]/g, '$1')
  const out: Segment[] = []
  const re = /\s?\[\[([^\]\s]+)\]\]/g
  let last = 0
  for (let m = re.exec(text); m; m = re.exec(text)) {
    let before = text.slice(last, m.index)
    const e = byId.get(m[1])
    let label: string | null = null
    if (e) {
      // Le nom (ou un alias) écrit juste avant la citation.
      const names = [e.name, ...e.aliases].sort((a, b) => b.length - a.length)
      const tail = fold(before)
      const hit = names.find((n) => n && tail.endsWith(fold(n)))
      if (hit) {
        label = hit === e.name ? null : before.slice(before.length - hit.length)
        before = before.slice(0, before.length - hit.length)
      }
    }
    if (before) out.push({ text: before })
    if (e) out.push({ id: e.id, label })
    last = m.index + m[0].length
  }
  if (last < text.length) out.push({ text: text.slice(last) })
  return out
}

function Inline({ text }: { text: string }) {
  const state = useWorkspace()
  // **gras**
  const bold = (s: string, key: string) =>
    s.split(/\*\*(.+?)\*\*/g).map((part, i) => (i % 2 ? <b key={`${key}-${i}`}>{part}</b> : <Fragment key={`${key}-${i}`}>{part}</Fragment>))
  return (
    <>
      {splitCitations(text, state.entityById).map((seg, i) =>
        'id' in seg ? <CitedChip key={i} id={seg.id} label={seg.label} /> : <Fragment key={i}>{bold(seg.text, String(i))}</Fragment>
      )}
    </>
  )
}

function CitedChip({ id, label }: { id: string; label: string | null }) {
  const state = useWorkspace()
  const e = state.entityById.get(id)
  const look = typeLook(state, e?.typeId ?? null)
  return (
    <button className="cite-chip" style={{ borderColor: look.color }} onClick={() => ws.openEntity(id)} title="Ouvrir la fiche">
      {look.icon} {label ?? e?.name}
    </button>
  )
}

/** Texte de l'IA : paragraphes, listes à puces, gras et fiches citées. */
export function AiText({ text }: { text: string }) {
  const blocks: ReactNode[] = []
  let list: string[] = []
  const flush = () => {
    if (list.length) {
      const items = list
      blocks.push(
        <ul key={blocks.length}>
          {items.map((t, i) => (
            <li key={i}>
              <Inline text={t} />
            </li>
          ))}
        </ul>
      )
      list = []
    }
  }
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    const bullet = /^([-*•]|\d+[.)])\s+(.*)$/.exec(line)
    if (bullet) {
      list.push(bullet[2])
      continue
    }
    flush()
    if (line) blocks.push(<p key={blocks.length}>{<Inline text={line.replace(/^#+\s*/, '')} />}</p>)
  }
  flush()
  return <div className="ai-text">{blocks}</div>
}

/** Texte de l'IA → document de l'éditeur, les citations devenant des mentions @. */
export function textToDoc(text: string, byId: Map<string, EntitySummary>): RichNode[] {
  return text
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => ({
      type: 'paragraph',
      content: splitCitations(line.replace(/\*\*(.+?)\*\*/g, '$1'), byId).map((seg) =>
        'id' in seg ? { type: 'mention', attrs: { id: seg.id, label: seg.label } } : { type: 'text', text: seg.text }
      )
    }))
}

/** Ajoute des paragraphes à la fin du texte d'une fiche ou d'un élément du manuscrit. */
async function appendTo(target: AiTarget, paragraphs: RichNode[]): Promise<void> {
  const join = (doc: RichNode | null): RichNode => ({ type: 'doc', content: [...(doc?.content ?? []), ...paragraphs] })
  if (target.kind === 'entity') {
    const e = await api.entities.get(target.id)
    if (!e) throw new Error('Fiche introuvable')
    ws.upsertEntity(await api.entities.update(target.id, { content: join(e.content) }))
  } else {
    const n = await api.story.get(target.id)
    if (!n) throw new Error('Élément introuvable')
    ws.upsertStory(await api.story.update(target.id, { content: join(n.content) }))
  }
}

// ───────────── Vue principale ─────────────

export function AiView({ tab: wanted, target, suggest, run }: { tab?: AiTab; target?: AiTarget; suggest?: AiSuggestKind; run?: number }) {
  const st = useAiStatus()
  const [tab, setTab] = useState<AiTab>(wanted ?? 'ask')
  useEffect(() => {
    if (wanted) setTab(wanted)
  }, [wanted, run])
  useEffect(() => {
    if (st && !st.enabled && !wanted) setTab('settings')
  }, [st?.enabled]) // eslint-disable-line react-hooks/exhaustive-deps

  const tabs = [
    ['ask', '💬 Assistant'],
    ['check', '🔎 Cohérence'],
    ['ideas', '💡 Idées'],
    ['extract', '📥 Extraction'],
    ['settings', '⚙️ Réglages']
  ] as const

  return (
    <div className="ai-view">
      <div className="row space">
        <h1>✨ Assistant IA</h1>
        <div className="row gap">
          {tabs.map(([id, label]) => (
            <button key={id} className={`btn small ${tab === id ? 'primary' : ''}`} onClick={() => setTab(id)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      {!st ? (
        <p className="muted">Chargement…</p>
      ) : tab === 'settings' ? (
        <AiSettings st={st} />
      ) : !st.enabled ? (
        <div className="empty-state">
          <div className="big-icon">✨</div>
          <h2>L’assistant IA est désactivé</h2>
          <p className="muted">Il est facultatif : Claude, Gemini, GPT, un modèle local ou un autre service, au choix. Une fois activé, il n’envoie vos données qu’au moment où vous lui demandez quelque chose.</p>
          <button className="btn primary" onClick={() => setTab('settings')}>
            Ouvrir les réglages
          </button>
        </div>
      ) : (
        <>
          {tab === 'ask' && <Assistant />}
          {tab === 'check' && <Checker initial={target} run={wanted === 'check' ? run : undefined} />}
          {tab === 'ideas' && <Ideas initialKind={suggest} initialTarget={target} run={wanted === 'ideas' ? run : undefined} />}
          {tab === 'extract' && <Extraction />}
        </>
      )}
    </div>
  )
}

function Privacy({ children }: { children: ReactNode }) {
  return <p className="muted small ai-privacy">🔒 {children}</p>
}

// ───────────── Réglages ─────────────

function AiSettings({ st }: { st: AiStatus }) {
  const info = providerInfo(st.provider)
  const [key, setKey] = useState('')
  const [url, setUrl] = useState(st.baseURL)
  const [model, setModel] = useState(st.model)
  const [models, setModels] = useState<string[]>([])
  const [loadingModels, setLoadingModels] = useState(false)
  const [testing, setTesting] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null)

  // Les champs suivent le fournisseur choisi.
  useEffect(() => {
    setUrl(st.baseURL)
    setModel(st.model)
    setModels([])
    setResult(null)
    setKey('')
  }, [st.provider]) // eslint-disable-line react-hooks/exhaustive-deps

  const save = async (patch: Parameters<typeof api.ai.configure>[0]) => {
    try {
      await api.ai.configure(patch)
      return await refreshAiStatus()
    } catch (err) {
      ui.toast(errorMessage(err), 'error')
      return null
    }
  }
  const loadModels = async () => {
    setLoadingModels(true)
    const r = await api.ai.models()
    setLoadingModels(false)
    if (r.ok) {
      setModels(r.value)
      if (!r.value.length) ui.toast('Aucun modèle trouvé')
      else ui.toast(`${r.value.length} modèle${r.value.length > 1 ? 's' : ''} trouvé${r.value.length > 1 ? 's' : ''}`)
    } else ui.toast(r.error, 'error')
  }
  const test = async () => {
    setTesting(true)
    setResult(null)
    const r = await api.ai.test()
    setTesting(false)
    setResult(r.ok ? { ok: true, text: r.value } : { ok: false, text: r.error })
  }

  return (
    <div className="ai-settings">
      <label className="ai-toggle">
        <input type="checkbox" checked={st.enabled} onChange={(e) => save({ enabled: e.target.checked })} />
        <div>
          <b>Activer l’assistant IA</b>
          <div className="muted small">
            Facultatif. Rien n’est envoyé tant que vous ne cliquez pas sur une action (poser une question, vérifier, demander des idées, analyser un
            texte) ; seuls la demande et les extraits utiles du projet partent alors, vers le fournisseur choisi ci-dessous.
          </div>
        </div>
      </label>

      <section className="ai-card">
        <h3>Fournisseur</h3>
        <div className="ai-providers">
          {AI_PROVIDERS.map((p) => (
            <button key={p.id} className={`ai-provider ${st.provider === p.id ? 'active' : ''}`} onClick={() => save({ provider: p.id })}>
              <span className="ai-provider-icon">{p.icon}</span>
              <b>{p.label}</b>
              <span className="muted small">{p.note}</span>
              {st.providers[p.id].hasSavedKey && <span className="ai-provider-key">🔑 {st.providers[p.id].keyHint}</span>}
            </button>
          ))}
        </div>
        <p className="muted small">
          {info.remote
            ? `Les demandes partent chez ${info.label.replace(/ \(.*\)$/, '')}, qui les facture sur votre compte selon le modèle et la quantité de texte.`
            : 'Le modèle tourne sur votre ordinateur : rien ne quitte la machine. Le lore envoyé est réduit, car ces modèles retiennent moins de texte.'}
        </p>
      </section>

      {info.editableURL && (
        <section className="ai-card">
          <h3>Adresse de l’API</h3>
          <div className="row gap">
            <input
              className="input"
              value={url}
              placeholder={st.provider === 'custom' ? 'https://api.mistral.ai/v1, https://openrouter.ai/api/v1…' : 'http://localhost:11434/v1'}
              onChange={(e) => setUrl(e.target.value)}
              onBlur={() => url !== st.baseURL && save({ baseURL: url })}
            />
          </div>
          {st.provider === 'local' ? (
            <div className="row gap wrap">
              {LOCAL_PRESETS.map((p) => (
                <button
                  key={p.label}
                  className={`btn small ${st.baseURL === p.url ? 'primary' : 'ghost'}`}
                  onClick={() => {
                    setUrl(p.url)
                    save({ baseURL: p.url })
                  }}
                >
                  {p.label}
                </button>
              ))}
              <span className="muted small">Le serveur doit être lancé, avec au moins un modèle installé (ex. « ollama pull qwen3 »).</span>
            </div>
          ) : (
            <p className="muted small">Tout service qui propose une API compatible OpenAI (adresse se terminant en général par /v1).</p>
          )}
        </section>
      )}

      <section className="ai-card">
        <h3>Clé API{info.needsKey ? '' : ' (facultative)'}</h3>
        {st.hasSavedKey ? (
          <div className="row gap">
            <span>
              Clé enregistrée <code>{st.keyHint}</code>
            </span>
            <button className="btn small danger ghost" onClick={() => save({ apiKey: null })}>
              Effacer
            </button>
          </div>
        ) : st.envKey ? (
          <p className="small">Aucune clé enregistrée : la clé trouvée dans les variables d’environnement sera utilisée.</p>
        ) : info.needsKey ? (
          <p className="small">
            Aucune clé enregistrée.{' '}
            {info.keyHelp && (
              <>
                Créez-en une sur{' '}
                <a href={info.keyHelp} target="_blank" rel="noreferrer">
                  {new URL(info.keyHelp).host}
                </a>
                {st.provider === 'anthropic' && (
                  <>
                    , ou connectez-vous avec <code>ant auth login</code> dans un terminal
                  </>
                )}
                .
              </>
            )}
          </p>
        ) : null}
        <div className="row gap">
          <input
            className="input"
            type="password"
            placeholder={st.hasSavedKey ? 'Remplacer par une nouvelle clé…' : info.keyPlaceholder}
            value={key}
            onChange={(e) => setKey(e.target.value)}
            autoComplete="off"
          />
          <button
            className="btn primary"
            disabled={!key.trim()}
            onClick={async () => {
              await save({ apiKey: key })
              setKey('')
              ui.toast('Clé enregistrée')
            }}
          >
            Enregistrer
          </button>
        </div>
        <p className="muted small">
          {st.secureStorage
            ? 'Les clés sont chiffrées par le trousseau du système et restent sur cet ordinateur. Elles ne sont jamais incluses dans les exports de projet.'
            : 'Le trousseau du système n’est pas disponible : les clés sont seulement brouillées dans le fichier de réglages de l’application (pas dans les projets ni leurs exports).'}
        </p>
      </section>

      <section className="ai-card">
        <h3>Modèle</h3>
        {st.provider === 'anthropic' ? (
          <div className="ai-models">
            {AI_MODELS.map((m) => (
              <label key={m.id} className={`ai-model ${(st.model || AI_MODELS[0].id) === m.id ? 'active' : ''}`}>
                <input type="radio" name="ai-model" checked={(st.model || AI_MODELS[0].id) === m.id} onChange={() => save({ model: m.id })} />
                <b>{m.label}</b>
                <span className="muted small">{m.note}</span>
              </label>
            ))}
          </div>
        ) : (
          <>
            <div className="row gap">
              <input
                className="input"
                list="ai-model-list"
                value={model}
                placeholder={info.modelPlaceholder}
                onChange={(e) => setModel(e.target.value)}
                onBlur={() => model !== st.model && save({ model })}
              />
              <datalist id="ai-model-list">
                {models.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
              <button className="btn" disabled={loadingModels} onClick={loadModels}>
                {loadingModels ? 'Recherche…' : 'Lister les modèles'}
              </button>
            </div>
            {models.length > 0 && (
              <div className="ai-model-chips">
                {models.slice(0, 40).map((m) => (
                  <button
                    key={m}
                    className={`chip ${st.model === m ? 'on' : ''}`}
                    onClick={() => {
                      setModel(m)
                      save({ model: m })
                    }}
                  >
                    {m}
                  </button>
                ))}
              </div>
            )}
            <p className="muted small">
              Choisissez un modèle récent et capable : la vérification de cohérence et l’extraction demandent des réponses structurées que les petits modèles
              réussissent moins bien.
            </p>
          </>
        )}
      </section>

      <div className="row gap">
        <button className="btn" disabled={testing || !st.enabled} onClick={test}>
          {testing ? 'Test en cours…' : 'Tester la connexion'}
        </button>
        {result && <span className={result.ok ? 'ai-ok' : 'ai-error'}>{result.text}</span>}
        {!st.enabled && <span className="muted small">Activez l’assistant pour tester.</span>}
      </div>
    </div>
  )
}

// ───────────── Assistant (questions sur le lore) ─────────────

interface Turn extends AiChatTurn {
  entityIds?: string[]
  storyIds?: string[]
  error?: boolean
}

/** Conversations par projet, conservées tant que l'application est ouverte. */
const conversations = new Map<string, Turn[]>()

function Assistant() {
  const state = useWorkspace()
  const projectId = state.project?.id ?? ''
  const [turns, setTurns] = useState<Turn[]>(() => conversations.get(projectId) ?? [])
  const [question, setQuestion] = useState('')
  const [pending, setPending] = useState<{ id: string; text: string } | null>(null)
  const endRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    conversations.set(projectId, turns)
  }, [projectId, turns])
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' })
  }, [turns, pending?.text])
  useEffect(
    () =>
      onAiDelta((d) => {
        setPending((p) => (p && p.id === d.requestId ? { ...p, text: p.text + d.text } : p))
      }),
    []
  )

  const send = async () => {
    const q = question.trim()
    if (!q || pending) return
    const history: AiChatTurn[] = turns.filter((t) => !t.error).map(({ role, text }) => ({ role, text }))
    const id = `ask-${Date.now()}`
    setTurns((t) => [...t, { role: 'user', text: q }])
    setQuestion('')
    setPending({ id, text: '' })
    const r = await api.ai.ask(q, history, id)
    setPending(null)
    setTurns((t) => [
      ...t,
      r.ok
        ? { role: 'assistant', text: r.value.text, entityIds: r.value.entityIds, storyIds: r.value.storyIds }
        : { role: 'assistant', text: r.error, error: true }
    ])
  }

  return (
    <div className="ai-chat">
      <div className="ai-messages">
        {turns.length === 0 && !pending && (
          <div className="ai-intro">
            <p>Posez une question sur votre monde : l’assistant cherche les fiches et les passages utiles, puis répond en les citant.</p>
            <div className="row gap wrap">
              {['Qui sont les personnages principaux et que veulent-ils ?', 'Quels conflits pourraient éclater entre les factions ?', 'Résume la chronologie du monde.'].map(
                (s) => (
                  <button key={s} className="btn small ghost" onClick={() => setQuestion(s)}>
                    {s}
                  </button>
                )
              )}
            </div>
          </div>
        )}
        {turns.map((t, i) => (
          <div key={i} className={`ai-msg ${t.role} ${t.error ? 'error' : ''}`}>
            {t.role === 'user' ? <p>{t.text}</p> : t.error ? <p>⚠ {t.text}</p> : <AiText text={t.text} />}
            {t.entityIds && (t.entityIds.length > 0 || (t.storyIds?.length ?? 0) > 0) && (
              <details className="ai-sources">
                <summary className="muted small">
                  Contexte envoyé : {t.entityIds.length} fiche{t.entityIds.length > 1 ? 's' : ''}
                  {t.storyIds?.length ? `, ${t.storyIds.length} passage${t.storyIds.length > 1 ? 's' : ''} du manuscrit` : ''}
                </summary>
                <div className="chips">
                  {t.entityIds.map((id) => (
                    <EntityChip key={id} id={id} />
                  ))}
                  {t.storyIds?.map((id) => (
                    <StoryChip key={id} id={id} />
                  ))}
                </div>
              </details>
            )}
          </div>
        ))}
        {pending && (
          <div className="ai-msg assistant pending">
            {pending.text ? <AiText text={pending.text} /> : <p className="muted">Recherche dans le lore et réflexion…</p>}
          </div>
        )}
        <div ref={endRef} />
      </div>
      <div className="ai-input">
        <textarea
          className="input"
          rows={2}
          value={question}
          placeholder="Votre question… (Entrée pour envoyer, Maj+Entrée pour aller à la ligne)"
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              send()
            }
          }}
        />
        <div className="column gap">
          {pending ? (
            <button className="btn" onClick={() => api.ai.cancel(pending.id)}>
              Arrêter
            </button>
          ) : (
            <button className="btn primary" disabled={!question.trim()} onClick={send}>
              Envoyer
            </button>
          )}
          {turns.length > 0 && !pending && (
            <button className="btn small ghost" onClick={() => setTurns([])}>
              Nouvelle conversation
            </button>
          )}
        </div>
      </div>
      <Privacy>Chaque question est envoyée avec la liste des fiches et le détail de celles qui semblent utiles.</Privacy>
    </div>
  )
}

// ───────────── Choix de la cible (fiche ou élément du manuscrit) ─────────────

function storyOptions(state: WorkspaceState) {
  const order = readingOrder(state.story)
  const depth = (id: string): number => {
    let d = 0
    for (let n = state.storyById.get(id); n?.parentId; n = state.storyById.get(n.parentId)) d++
    return d
  }
  // Les éléments hors de l'ordre de lecture (tomes vides…) sont ajoutés à la fin.
  const seen = new Set(order.map((e) => e.node.id))
  const nodes = [...order.map((e) => e.node), ...state.story.filter((n) => !seen.has(n.id))]
  return nodes.map((n) => ({ id: n.id, label: `${'  '.repeat(depth(n.id))}${STORY_KIND_ICON[n.kind]} ${n.title}` }))
}

function TargetPicker({
  value,
  onChange,
  kinds,
  typeId,
  optional
}: {
  value: AiTarget | null
  onChange: (t: AiTarget | null) => void
  kinds: ('story' | 'entity')[]
  typeId?: string
  optional?: boolean
}) {
  const state = useWorkspace()
  const [kind, setKind] = useState<'story' | 'entity'>(value?.kind ?? kinds[0])
  useEffect(() => {
    if (value) setKind(value.kind)
  }, [value])
  const options = useMemo(() => storyOptions(state), [state])
  return (
    <div className="row gap wrap ai-target">
      {kinds.length > 1 && (
        <select
          className="input small"
          value={kind}
          onChange={(e) => {
            setKind(e.target.value as 'story' | 'entity')
            onChange(null)
          }}
        >
          <option value="story">Élément du manuscrit</option>
          <option value="entity">Fiche</option>
        </select>
      )}
      {kind === 'story' ? (
        <select className="input small" value={value?.kind === 'story' ? value.id : ''} onChange={(e) => onChange(e.target.value ? { kind: 'story', id: e.target.value } : null)}>
          <option value="">{optional ? '(aucun en particulier)' : 'Choisir…'}</option>
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
      ) : value?.kind === 'entity' ? (
        <EntityChip id={value.id} onRemove={() => onChange(null)} />
      ) : (
        <div className="ai-picker">
          <EntityPicker typeId={typeId} onPick={(id) => onChange({ kind: 'entity', id })} placeholder="Choisir une fiche…" />
        </div>
      )}
    </div>
  )
}

function TargetChip({ target }: { target: AiTarget }) {
  return target.kind === 'entity' ? <EntityChip id={target.id} /> : <StoryChip id={target.id} />
}

// ───────────── Cohérence ─────────────

const SEVERITY_LABEL = { error: 'Contradiction', warning: 'Probable', note: 'À vérifier' }

function Checker({ initial, run }: { initial?: AiTarget; run?: number }) {
  const [target, setTarget] = useState<AiTarget | null>(initial ?? null)
  const [busy, setBusy] = useState(false)
  const [report, setReport] = useState<(AiCheckReport & { target: AiTarget }) | null>(null)
  const [error, setError] = useState<string | null>(null)

  const check = async (t: AiTarget | null = target) => {
    if (!t || busy) return
    setBusy(true)
    setError(null)
    setReport(null)
    const r = await api.ai.check(t)
    setBusy(false)
    if (r.ok) setReport({ ...r.value, target: t })
    else setError(r.error)
  }
  // Ouvert depuis un éditeur : on vérifie tout de suite (l'utilisateur a cliqué « Vérifier »).
  useEffect(() => {
    if (run && initial) {
      setTarget(initial)
      check(initial)
    }
  }, [run]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="ai-panel">
      <p className="muted small">
        Compare une scène, un chapitre ou une fiche avec le reste du lore : traits des personnages, âges et morts à la date de la scène, chronologie, ce que
        chacun sait à ce moment, scènes précédentes.
      </p>
      <div className="row gap wrap">
        <TargetPicker value={target} onChange={setTarget} kinds={['story', 'entity']} />
        <button className="btn primary" disabled={!target || busy} onClick={() => check()}>
          {busy ? 'Vérification…' : 'Vérifier la cohérence'}
        </button>
      </div>
      <Privacy>Le texte vérifié est envoyé avec les fiches qu’il cite, leurs proches, les événements liés et le résumé des scènes précédentes.</Privacy>
      {busy && <p className="muted">L’IA relit le texte et le compare au lore… (cela peut prendre une minute)</p>}
      {error && <p className="ai-error">⚠ {error}</p>}
      {report && (
        <>
          <div className="row gap wrap muted small">
            Vérifié : <TargetChip target={report.target} /> — contexte : {report.entityIds.length} fiche{report.entityIds.length > 1 ? 's' : ''}
          </div>
          {report.issues.length === 0 ? (
            <div className="empty-state small-empty">
              <div className="big-icon">✅</div>
              <h2>Aucune incohérence trouvée</h2>
            </div>
          ) : (
            report.issues.map((i, k) => (
              <div key={k} className={`issue-card ai-issue ${i.severity}`}>
                <div className="ai-issue-head">
                  <span className={`ai-badge ${i.severity}`}>{SEVERITY_LABEL[i.severity] ?? i.severity}</span>
                </div>
                {i.quote && <blockquote>{i.quote}</blockquote>}
                <AiText text={i.problem} />
                {i.suggestion && (
                  <div className="ai-suggestion">
                    <b>Suggestion :</b> <AiText text={i.suggestion} />
                  </div>
                )}
                {i.entityIds.length > 0 && (
                  <div className="chips">
                    {i.entityIds.map((id) => (
                      <EntityChip key={id} id={id} />
                    ))}
                  </div>
                )}
              </div>
            ))
          )}
        </>
      )}
    </div>
  )
}

// ───────────── Idées ─────────────

const KIND_TARGET: Record<AiSuggestKind, { kinds: ('story' | 'entity')[]; typeId?: string; required: boolean; hint: string }> = {
  twist: { kinds: ['story'], required: false, hint: 'Après quel élément du manuscrit ?' },
  motivation: { kinds: ['entity'], typeId: 'character', required: true, hint: 'Quel personnage ?' },
  description: { kinds: ['entity'], typeId: 'place', required: true, hint: 'Quel lieu ?' },
  free: { kinds: ['entity', 'story'], required: false, hint: 'À propos de (facultatif)' }
}

function Ideas({ initialKind, initialTarget, run }: { initialKind?: AiSuggestKind; initialTarget?: AiTarget; run?: number }) {
  const state = useWorkspace()
  const [kind, setKind] = useState<AiSuggestKind>(initialKind ?? 'twist')
  const [target, setTarget] = useState<AiTarget | null>(initialTarget ?? null)
  const [request, setRequest] = useState('')
  const [busy, setBusy] = useState(false)
  const [ideas, setIdeas] = useState<(AiIdea & { added?: boolean })[] | null>(null)
  const [usedTarget, setUsedTarget] = useState<AiTarget | null>(null)
  const [error, setError] = useState<string | null>(null)
  const spec = KIND_TARGET[kind]

  const go = async (k = kind, t = target) => {
    if (busy || (KIND_TARGET[k].required && !t) || (k === 'free' && !request.trim())) return
    setBusy(true)
    setError(null)
    setIdeas(null)
    const r = await api.ai.suggest(k, t, request)
    setBusy(false)
    setUsedTarget(t)
    if (r.ok) setIdeas(r.value)
    else setError(r.error)
  }
  useEffect(() => {
    if (run && initialKind) {
      setKind(initialKind)
      setTarget(initialTarget ?? null)
      go(initialKind, initialTarget ?? null)
    }
  }, [run]) // eslint-disable-line react-hooks/exhaustive-deps

  const add = async (idea: AiIdea, index: number) => {
    if (!usedTarget) return
    try {
      await appendTo(usedTarget, [
        { type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text: idea.title }] },
        ...textToDoc(idea.text, state.entityById)
      ])
      setIdeas((list) => list?.map((x, i) => (i === index ? { ...x, added: true } : x)) ?? null)
      ui.toast('Ajouté à la fin du texte')
    } catch (err) {
      ui.toast(errorMessage(err), 'error')
    }
  }

  return (
    <div className="ai-panel">
      <div className="row gap wrap">
        {(Object.keys(AI_SUGGEST_LABEL) as AiSuggestKind[]).map((k) => (
          <button
            key={k}
            className={`btn small ${kind === k ? 'primary' : ''}`}
            onClick={() => {
              setKind(k)
              if (target && !KIND_TARGET[k].kinds.includes(target.kind)) setTarget(null)
            }}
          >
            {AI_SUGGEST_LABEL[k]}
          </button>
        ))}
      </div>
      <div className="row gap wrap">
        <span className="small">{spec.hint}</span>
        <TargetPicker key={kind} value={target} onChange={setTarget} kinds={spec.kinds} typeId={spec.typeId} optional={!spec.required} />
      </div>
      <textarea
        className="input"
        rows={2}
        value={request}
        onChange={(e) => setRequest(e.target.value)}
        placeholder={kind === 'free' ? 'Votre demande (ex. « des noms de fêtes religieuses pour l’Empire »)' : 'Précisions facultatives (ton, contraintes…)'}
      />
      <div className="row gap">
        <button className="btn primary" disabled={busy || (spec.required && !target) || (kind === 'free' && !request.trim())} onClick={() => go()}>
          {busy ? 'Réflexion…' : 'Proposer des idées'}
        </button>
      </div>
      <Privacy>La demande est envoyée avec la liste des fiches, le détail de celles qui sont utiles, les fils narratifs et les secrets.</Privacy>
      {error && <p className="ai-error">⚠ {error}</p>}
      {ideas && ideas.length === 0 && <p className="muted">Aucune idée proposée.</p>}
      <div className="ai-ideas">
        {ideas?.map((idea, i) => (
          <div key={i} className="ai-idea">
            <h3>{idea.title}</h3>
            <AiText text={idea.text} />
            <div className="row gap">
              <button
                className="btn small ghost"
                onClick={() => {
                  navigator.clipboard.writeText(`${idea.title}\n${idea.text.replace(/\s?\[\[[^\]]+\]\]/g, '')}`)
                  ui.toast('Copié')
                }}
              >
                Copier
              </button>
              {usedTarget && (
                <button className="btn small ghost" disabled={idea.added} onClick={() => add(idea, i)}>
                  {idea.added ? '✓ Ajouté' : usedTarget.kind === 'entity' ? 'Ajouter à la fiche' : 'Ajouter au texte'}
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

// ───────────── Extraction ─────────────

interface Proposal extends AiExtracted {
  key: number
  selected: boolean
  createdId?: string
}

function Extraction() {
  const state = useWorkspace()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [items, setItems] = useState<Proposal[] | null>(null)

  const analyse = async () => {
    if (!text.trim() || busy) return
    setBusy(true)
    setError(null)
    setItems(null)
    const r = await api.ai.extract(text)
    setBusy(false)
    if (r.ok) setItems(r.value.map((x, i) => ({ ...x, key: i, selected: !x.existingId })))
    else setError(r.error)
  }

  const patch = (key: number, p: Partial<Proposal>) => setItems((list) => list?.map((x) => (x.key === key ? { ...x, ...p } : x)) ?? null)

  /** Valeurs des champs compatibles avec le type choisi (nombre, choix dans la liste). */
  const fieldsFor = (x: Proposal): Record<string, unknown> => {
    const type = x.typeId ? state.typeById.get(x.typeId) : null
    const out: Record<string, unknown> = {}
    for (const f of x.fields) {
      const def = type?.fields.find((d) => d.key === f.key)
      if (!def) continue
      if (def.kind === 'number') {
        const n = Number(f.value.replace(',', '.'))
        if (Number.isFinite(n)) out[def.key] = n
      } else if (def.kind === 'select') {
        const opt = def.options?.find((o) => fold(o) === fold(f.value))
        if (opt) out[def.key] = opt
      } else out[def.key] = f.value
    }
    return out
  }

  const create = async (x: Proposal) => {
    const e = await api.entities.create(x.typeId, x.name)
    const content: RichNode | null = x.summary ? { type: 'doc', content: textToDoc(x.summary, state.entityById) } : null
    const saved = await api.entities.update(e.id, { aliases: x.aliases, fields: fieldsFor(x), content })
    ws.upsertEntity(saved)
    patch(x.key, { createdId: saved.id, selected: false })
  }

  const createSelected = async () => {
    const chosen = items?.filter((x) => x.selected && !x.createdId && x.name.trim()) ?? []
    try {
      for (const x of chosen) await create(x)
      ui.toast(`${chosen.length} fiche${chosen.length > 1 ? 's' : ''} créée${chosen.length > 1 ? 's' : ''}`)
    } catch (err) {
      ui.toast(errorMessage(err), 'error')
    }
  }

  const complete = async (x: Proposal) => {
    if (!x.existingId || !x.summary) return
    try {
      await appendTo({ kind: 'entity', id: x.existingId }, textToDoc(x.summary, state.entityById))
      patch(x.key, { createdId: x.existingId, selected: false })
      ui.toast('Résumé ajouté à la fiche existante')
    } catch (err) {
      ui.toast(errorMessage(err), 'error')
    }
  }

  const count = items?.filter((x) => x.selected && !x.createdId).length ?? 0

  return (
    <div className="ai-panel">
      <p className="muted small">
        Collez un texte (notes, chapitre, résumé…) : l’IA propose les fiches à créer. Vous choisissez celles à garder, et pouvez corriger le nom et le
        type avant la création.
      </p>
      <textarea className="input ai-extract-text" rows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder="Collez votre texte ici…" />
      <div className="row gap">
        <button className="btn primary" disabled={!text.trim() || busy} onClick={analyse}>
          {busy ? 'Analyse…' : 'Analyser le texte'}
        </button>
        {items && items.length > 0 && (
          <button className="btn" disabled={!count} onClick={createSelected}>
            Créer les fiches cochées ({count})
          </button>
        )}
      </div>
      <Privacy>Le texte est envoyé avec la liste des types de fiches et des fiches existantes (pour repérer les doublons).</Privacy>
      {error && <p className="ai-error">⚠ {error}</p>}
      {items && items.length === 0 && <p className="muted">Aucun élément de lore trouvé dans ce texte.</p>}
      <div className="ai-extracted">
        {items?.map((x) => {
          const type = x.typeId ? state.typeById.get(x.typeId) : null
          return (
            <div key={x.key} className={`ai-proposal ${x.selected ? 'selected' : ''} ${x.createdId ? 'done' : ''}`}>
              <div className="row gap">
                <input type="checkbox" checked={x.selected} disabled={!!x.createdId} onChange={(e) => patch(x.key, { selected: e.target.checked })} />
                <input className="input small ai-proposal-name" value={x.name} disabled={!!x.createdId} onChange={(e) => patch(x.key, { name: e.target.value })} />
                <select className="input small" value={x.typeId ?? ''} disabled={!!x.createdId} onChange={(e) => patch(x.key, { typeId: e.target.value || null })}>
                  <option value="">📝 Fiche libre</option>
                  {state.types.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.icon} {t.name}
                    </option>
                  ))}
                </select>
                {x.createdId && <EntityChip id={x.createdId} />}
              </div>
              {x.aliases.length > 0 && <div className="muted small">Alias : {x.aliases.join(', ')}</div>}
              {x.summary && <AiText text={x.summary} />}
              {x.fields.length > 0 && (
                <div className="ai-fields small">
                  {x.fields.map((f) => (
                    <span key={f.key}>
                      <b>{type?.fields.find((d) => d.key === f.key)?.label ?? f.key} :</b> {f.value}
                    </span>
                  ))}
                </div>
              )}
              {x.existingId && !x.createdId && (
                <div className="ai-duplicate small">
                  Semble déjà exister : <EntityChip id={x.existingId} />
                  {x.summary && (
                    <button className="btn small ghost" onClick={() => complete(x)}>
                      Ajouter le résumé à cette fiche
                    </button>
                  )}
                </div>
              )}
              {x.note && <div className="muted small">{x.note}</div>}
            </div>
          )
        })}
      </div>
    </div>
  )
}
