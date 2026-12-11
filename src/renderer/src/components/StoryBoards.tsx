import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import dagre from '@dagrejs/dagre'
import type { Issue, Knowledge, SceneStatus, Secret, Thread, ThreadBeat, ThreadKind } from '@shared/types'
import { STATUS_LABEL, STATUSES, STORY_KIND_ICON, knownAt, readingOrder, storyFlow, type ReadingEntry } from '@shared/story'
import { api, errorMessage } from '../api'
import { useWorkspace, ws } from '../state'
import { ui } from './Dialogs'
import { EntityPicker } from './EntityPicker'

/** Lien vers un élément du manuscrit. */
export function StoryChip({ id }: { id: string }) {
  const state = useWorkspace()
  const n = state.storyById.get(id)
  if (!n) return <span className="chip broken">élément supprimé</span>
  return (
    <button className="chip story-chip" onClick={() => ws.openStory(id)}>
      {STORY_KIND_ICON[n.kind]} {n.title}
    </button>
  )
}

/** Branche, tome (et chapitre) qui contiennent chaque scène. */
function useSceneContext() {
  const state = useWorkspace()
  return useMemo(() => {
    const order = readingOrder(state.story)
    const scenes = order.filter((e) => e.node.kind === 'scene')
    return { order, scenes }
  }, [state.story])
}

// ───────────── Tableau kanban ─────────────

export function Kanban() {
  const state = useWorkspace()
  const { scenes } = useSceneContext()
  const [bookId, setBookId] = useState('')
  const [branchId, setBranchId] = useState('')
  const [charId, setCharId] = useState('')
  const [over, setOver] = useState<SceneStatus | null>(null)
  const dragging = useRef<string | null>(null)

  const books = state.story.filter((n) => n.kind === 'book')
  const branches = state.story.filter((n) => n.kind === 'branch')
  const visible = scenes.filter(
    (e) =>
      (!bookId || e.ancestors.includes(bookId)) &&
      (!branchId || e.branches.includes(branchId)) &&
      (!charId || e.node.povId === charId || e.node.present.includes(charId) || e.node.mentions.includes(charId))
  )

  const moveTo = async (id: string, status: SceneStatus) => {
    const n = state.storyById.get(id)
    if (!n || n.status === status) return
    ws.upsertStory({ ...n, status })
    try {
      await api.story.update(id, { status })
    } catch (err) {
      ui.toast(errorMessage(err), 'error')
      await ws.reloadStory()
    }
  }

  const chapterOf = (e: ReadingEntry) => {
    const ch = [...e.ancestors].reverse().map((a) => state.storyById.get(a)).find((a) => a?.kind === 'chapter')
    return ch?.title
  }

  return (
    <div className="kanban">
      <div className="graph-toolbar">
        <div className="row space">
          <h2>🗂 Tableau des scènes</h2>
          <span className="muted small">
            {visible.length} scène{visible.length > 1 ? 's' : ''} · glisse une carte pour changer son statut
          </span>
        </div>
        <div className="row gap wrap">
          <select className="input small" value={bookId} onChange={(e) => setBookId(e.target.value)}>
            <option value="">Tous les tomes</option>
            {books.map((b) => (
              <option key={b.id} value={b.id}>
                {b.title}
              </option>
            ))}
          </select>
          <select className="input small" value={branchId} onChange={(e) => setBranchId(e.target.value)}>
            <option value="">Toutes les branches</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                🔀 {b.title}
              </option>
            ))}
          </select>
          {charId ? (
            <button className="chip" onClick={() => setCharId('')}>
              👤 {state.entityById.get(charId)?.name} ×
            </button>
          ) : (
            <EntityPicker typeId="character" placeholder="Filtrer par personnage…" onPick={setCharId} />
          )}
        </div>
      </div>
      <div className="kanban-cols">
        {STATUSES.map((s) => {
          const cards = visible.filter((e) => e.node.status === s)
          return (
            <div
              key={s}
              className={`kanban-col status-${s} ${over === s ? 'over' : ''}`}
              onDragOver={(e) => {
                e.preventDefault()
                setOver(s)
              }}
              onDragLeave={() => setOver(null)}
              onDrop={(e) => {
                e.preventDefault()
                setOver(null)
                if (dragging.current) moveTo(dragging.current, s)
                dragging.current = null
              }}
            >
              <div className="kanban-head">
                <span className={`status-dot status-${s}`} /> {STATUS_LABEL[s]} <span className="muted small">{cards.length}</span>
              </div>
              {cards.map((e) => (
                <div
                  key={e.node.id}
                  className="kanban-card"
                  draggable
                  onDragStart={() => (dragging.current = e.node.id)}
                  onClick={() => ws.openStory(e.node.id)}
                >
                  <div className="kanban-title">{e.node.title}</div>
                  <div className="muted small">
                    {[chapterOf(e), ...e.branches.map((b) => `🔀 ${state.storyById.get(b)?.title}`)].filter(Boolean).join(' · ')}
                  </div>
                  {e.node.summary && <div className="kanban-summary">{e.node.summary}</div>}
                  <div className="row space small muted">
                    <span>{e.node.povId ? `👁 ${state.entityById.get(e.node.povId)?.name ?? ''}` : ''}</span>
                    <span>{e.node.words} mots</span>
                  </div>
                </div>
              ))}
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ───────────── Graphe de l'histoire et comparaison de branches ─────────────

const NODE_W = 170
const NODE_H = 44

export function StoryGraph() {
  const state = useWorkspace()
  const [tab, setTab] = useState<'graph' | 'compare'>('graph')
  const layout = useMemo(() => {
    const flow = storyFlow(state.story)
    const g = new dagre.graphlib.Graph()
    g.setGraph({ rankdir: 'LR', nodesep: 24, ranksep: 50, marginx: 30, marginy: 30 })
    g.setDefaultEdgeLabel(() => ({}))
    for (const n of flow.nodes) g.setNode(n.id, { width: NODE_W, height: NODE_H })
    for (const [a, b] of flow.edges) g.setEdge(a, b)
    dagre.layout(g)
    const gr = g.graph()
    return {
      nodes: flow.nodes.map((n) => ({ ...n, x: g.node(n.id).x, y: g.node(n.id).y })),
      edges: flow.edges.map(([a, b]) => ({ a, b, points: g.edge(a, b).points })),
      width: gr.width ?? 400,
      height: gr.height ?? 200
    }
  }, [state.story])

  return (
    <div className="story-graph">
      <div className="graph-toolbar">
        <div className="row space">
          <h2>🔀 Graphe de l'histoire</h2>
          <div className="row gap">
            <button className={`btn small ${tab === 'graph' ? 'primary' : ''}`} onClick={() => setTab('graph')}>
              Graphe
            </button>
            <button className={`btn small ${tab === 'compare' ? 'primary' : ''}`} onClick={() => setTab('compare')}>
              Comparer deux branches
            </button>
          </div>
        </div>
        {tab === 'graph' && <span className="muted small">Chaque chapitre (ou scène hors chapitre) dans l'ordre de lecture ; les branches sont les versions alternatives de la suite.</span>}
      </div>
      {tab === 'graph' ? (
        layout.nodes.length === 0 ? (
          <div className="empty-state">
            <p className="muted">Ajoute des chapitres dans le manuscrit pour voir le graphe.</p>
          </div>
        ) : (
          <div className="story-graph-canvas">
            <svg width={layout.width} height={layout.height}>
              <defs>
                <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                  <path d="M0,0 L10,5 L0,10 z" fill="#6b6e7d" />
                </marker>
              </defs>
              {layout.edges.map((e, i) => (
                <polyline key={i} points={e.points.map((p: { x: number; y: number }) => `${p.x},${p.y}`).join(' ')} fill="none" stroke="#6b6e7d" strokeWidth={1.5} markerEnd="url(#arrow)" />
              ))}
              {layout.nodes.map((n) => {
                const s = state.storyById.get(n.id)
                return (
                  <g key={n.id} transform={`translate(${n.x - NODE_W / 2},${n.y - NODE_H / 2})`} className={`flow-node kind-${n.kind}`} onClick={() => ws.openStory(n.id)}>
                    <rect width={NODE_W} height={NODE_H} rx={n.kind === 'branch' ? 22 : 8} />
                    <text x={12} y={NODE_H / 2 + 4}>
                      {STORY_KIND_ICON[n.kind]} {n.label.length > 19 ? `${n.label.slice(0, 18)}…` : n.label}
                    </text>
                    {s?.kind === 'scene' && <circle cx={NODE_W - 10} cy={10} r={4} className={`status-fill-${s.status}`} />}
                  </g>
                )
              })}
            </svg>
          </div>
        )
      ) : (
        <CompareBranches />
      )}
    </div>
  )
}

function CompareBranches() {
  const state = useWorkspace()
  const { scenes } = useSceneContext()
  const branches = state.story.filter((n) => n.kind === 'branch')
  const [a, setA] = useState(branches[0]?.id ?? '')
  const [b, setB] = useState(branches[1]?.id ?? '')

  const copyTo = async (sceneId: string, branchId: string) => {
    // La scène est copiée à la fin de la branche (ou de son dernier chapitre).
    const lastChapter = [...state.story]
      .filter((n) => n.parentId === branchId && n.kind === 'chapter')
      .sort((x, y) => x.sort - y.sort)
      .pop()
    try {
      const copy = await api.story.copy(sceneId, lastChapter?.id ?? branchId)
      await ws.reloadStory()
      ui.toast(`Scène copiée dans « ${state.storyById.get(lastChapter?.id ?? branchId)?.title} »`)
      return copy
    } catch (err) {
      ui.toast(errorMessage(err), 'error')
    }
  }

  if (branches.length < 2) {
    return (
      <div className="empty-state">
        <p className="muted">Il faut au moins deux branches. Dans le manuscrit, choisis un chapitre puis « 🔀 Embrancher après ».</p>
      </div>
    )
  }

  const column = (branchId: string, setBranch: (x: string) => void, other: string) => {
    const list = scenes.filter((e) => e.branches.includes(branchId))
    const words = list.reduce((s, e) => s + e.node.words, 0)
    return (
      <div className="compare-col">
        <select className="input" value={branchId} onChange={(e) => setBranch(e.target.value)}>
          {branches.map((br) => (
            <option key={br.id} value={br.id}>
              🔀 {br.title}
            </option>
          ))}
        </select>
        <div className="muted small">
          {list.length} scène{list.length > 1 ? 's' : ''} · {words} mots
        </div>
        {list.map((e) => (
          <div key={e.node.id} className="compare-scene">
            <div className="row space">
              <button className="link-btn" onClick={() => ws.openStory(e.node.id)}>
                🎬 {e.node.title}
              </button>
              {other && other !== branchId && (
                <button className="btn small ghost" title="Copier cette scène dans l'autre branche" onClick={() => copyTo(e.node.id, other)}>
                  Copier →
                </button>
              )}
            </div>
            {e.node.summary && <div className="muted small">{e.node.summary}</div>}
          </div>
        ))}
        {list.length === 0 && <p className="muted small">Aucune scène dans cette branche.</p>}
      </div>
    )
  }

  return (
    <div className="compare">
      {column(a, setA, b)}
      {column(b, setB, a)}
    </div>
  )
}

// ───────────── Fils narratifs ─────────────

const THREAD_KIND: Record<ThreadKind, string> = { subplot: 'Intrigue secondaire', mystery: 'Mystère', clue: 'Indice' }
const BEAT_ICON = { setup: '🌱', development: '🌿', payoff: '🌳' } as const
const BEAT_LABEL = { setup: 'Mise en place', development: 'Développement', payoff: 'Résolution' } as const

export function ThreadsView() {
  const state = useWorkspace()
  const { scenes } = useSceneContext()
  const [threads, setThreads] = useState<Thread[]>([])
  const [beats, setBeats] = useState<ThreadBeat[]>([])
  const [issues, setIssues] = useState<Issue[]>([])

  const reload = useCallback(() => {
    Promise.all([api.story.threads(), api.story.beats(), api.story.issues()]).then(([t, b, i]) => {
      setThreads(t)
      setBeats(b)
      setIssues(i)
    })
  }, [])
  useEffect(() => reload(), [reload, state.story])

  const save = async (t: Thread) => {
    setThreads((list) => list.map((x) => (x.id === t.id ? t : x)))
    await api.story.saveThread(t)
  }
  const create = async () => {
    const name = await ui.prompt('Nouveau fil narratif', '', 'Ex. : Le couteau rouillé, La trahison de Mira…')
    if (!name) return
    await api.story.saveThread({ id: '', name, kind: 'subplot', color: '#6d9dc5', description: '', sort: 0 })
    reload()
  }
  const sceneIndex = new Map(scenes.map((e, i) => [e.node.id, i]))

  return (
    <div className="threads-view">
      <div className="row space">
        <h1>🧵 Fils narratifs</h1>
        <button className="btn primary" onClick={create}>
          + Fil narratif
        </button>
      </div>
      <p className="muted small">
        Une intrigue secondaire, un mystère ou un indice : marque dans les scènes où il est <b>mis en place</b>, <b>développé</b> et <b>résolu</b>. Une mise en place
        sans résolution après elle déclenche une alerte.
      </p>
      {threads.length === 0 && <div className="empty-state muted">Aucun fil narratif pour l’instant.</div>}
      {threads.map((t) => {
        const tb = beats.filter((b) => b.threadId === t.id).sort((x, y) => (sceneIndex.get(x.sceneId) ?? 0) - (sceneIndex.get(y.sceneId) ?? 0))
        const warn = issues.filter((i) => i.id.startsWith('setup:') && tb.some((b) => i.id === `setup:${b.id}`))
        return (
          <section key={t.id} className="thread-card" style={{ borderLeftColor: t.color }}>
            <div className="row gap">
              <input type="color" value={t.color} onChange={(e) => save({ ...t, color: e.target.value })} />
              <input className="input thread-name" value={t.name} onChange={(e) => save({ ...t, name: e.target.value })} />
              <select className="input small" value={t.kind} onChange={(e) => save({ ...t, kind: e.target.value as ThreadKind })}>
                {Object.entries(THREAD_KIND).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
              <button
                className="chip-x"
                title="Supprimer le fil"
                onClick={async () => {
                  if (await ui.confirm(`Supprimer le fil « ${t.name} » ?`, undefined, 'Supprimer', true)) {
                    await api.story.removeThread(t.id)
                    reload()
                  }
                }}
              >
                ×
              </button>
            </div>
            <textarea className="input" rows={2} placeholder="Description, réponse du mystère…" value={t.description} onChange={(e) => save({ ...t, description: e.target.value })} />
            <div className="beats-line">
              {tb.map((b) => (
                <div key={b.id} className={`beat beat-${b.kind}`}>
                  <span title={BEAT_LABEL[b.kind]}>{BEAT_ICON[b.kind]}</span>
                  <StoryChip id={b.sceneId} />
                  <select className="input small" value={b.kind} onChange={(e) => api.story.saveBeat({ ...b, kind: e.target.value as ThreadBeat['kind'] }).then(reload)}>
                    {Object.entries(BEAT_LABEL).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                  <input className="input small" placeholder="Note" defaultValue={b.note} onBlur={(e) => e.target.value !== b.note && api.story.saveBeat({ ...b, note: e.target.value })} />
                  <button className="chip-x" onClick={() => api.story.removeBeat(b.id).then(reload)}>
                    ×
                  </button>
                </div>
              ))}
              <AddBeat threadId={t.id} scenes={scenes} onDone={reload} />
            </div>
            {warn.map((w) => (
              <div key={w.id} className="issue-line">
                ⚠ {w.message}
              </div>
            ))}
          </section>
        )
      })}
    </div>
  )
}

function AddBeat({ threadId, scenes, onDone }: { threadId: string; scenes: ReadingEntry[]; onDone: () => void }) {
  const [sceneId, setSceneId] = useState('')
  const [kind, setKind] = useState<ThreadBeat['kind']>('setup')
  if (!scenes.length) return <p className="muted small">Écris des scènes pour y rattacher ce fil.</p>
  return (
    <div className="row gap add-beat">
      <select className="input small" value={sceneId} onChange={(e) => setSceneId(e.target.value)}>
        <option value="">Choisir une scène…</option>
        {scenes.map((e) => (
          <option key={e.node.id} value={e.node.id}>
            {e.node.title}
          </option>
        ))}
      </select>
      <select className="input small" value={kind} onChange={(e) => setKind(e.target.value as ThreadBeat['kind'])}>
        {Object.entries(BEAT_LABEL).map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </select>
      <button
        className="btn small"
        disabled={!sceneId}
        onClick={async () => {
          await api.story.saveBeat({ id: '', threadId, sceneId, kind, note: '' })
          setSceneId('')
          onDone()
        }}
      >
        Ajouter
      </button>
    </div>
  )
}

// ───────────── Qui sait quoi ─────────────

export function KnowledgeView() {
  const state = useWorkspace()
  const { order, scenes } = useSceneContext()
  const [secrets, setSecrets] = useState<Secret[]>([])
  const [knowledge, setKnowledge] = useState<Knowledge[]>([])
  const [issues, setIssues] = useState<Issue[]>([])
  const [charId, setCharId] = useState('')
  const [sceneId, setSceneId] = useState('')

  const reload = useCallback(() => {
    Promise.all([api.story.secrets(), api.story.knowledge(), api.story.issues()]).then(([s, k, i]) => {
      setSecrets(s)
      setKnowledge(k)
      setIssues(i.filter((x) => x.id.startsWith('secret:')))
    })
  }, [])
  useEffect(() => reload(), [reload, state.story])

  const characters = useMemo(() => {
    const ids = new Set(knowledge.map((k) => k.entityId))
    for (const e of scenes) {
      if (e.node.povId) ids.add(e.node.povId)
      e.node.present.forEach((p) => ids.add(p))
    }
    return [...ids].filter((x) => state.entityById.has(x))
  }, [knowledge, scenes, state.entityById])

  const scene = sceneId || scenes.at(-1)?.node.id || ''
  const known = charId && scene ? knownAt(order, knowledge, charId, scene) : new Map<string, string>()

  const create = async () => {
    const title = await ui.prompt('Nouveau secret', '', 'Ex. : Mira est la reine en exil')
    if (!title) return
    await api.story.saveSecret({ id: '', title, description: '', sort: 0 })
    reload()
  }
  const saveSecret = async (s: Secret) => {
    setSecrets((list) => list.map((x) => (x.id === s.id ? s : x)))
    await api.story.saveSecret(s)
  }

  return (
    <div className="knowledge-view">
      <div className="row space">
        <h1>🤫 Qui sait quoi</h1>
        <button className="btn primary" onClick={create}>
          + Secret
        </button>
      </div>
      <p className="muted small">
        Un secret est une information. Dans le panneau d’une scène, indique quel personnage l’<b>apprend</b> ou l’<b>utilise</b>. Si un personnage utilise un secret avant de
        l’avoir appris (sur ce chemin de lecture), une alerte apparaît.
      </p>
      {issues.map((i) => (
        <div key={i.id} className="issue-card error">
          {i.message}
        </div>
      ))}

      <div className="knowledge-grid">
        <section>
          <h3 className="section-title">Secrets</h3>
          {secrets.length === 0 && <p className="muted small">Aucun secret.</p>}
          {secrets.map((s) => {
            const ks = knowledge.filter((k) => k.secretId === s.id)
            return (
              <div key={s.id} className="secret-card">
                <div className="row gap">
                  <input className="input grow" value={s.title} onChange={(e) => saveSecret({ ...s, title: e.target.value })} />
                  <button
                    className="chip-x"
                    onClick={async () => {
                      if (await ui.confirm(`Supprimer le secret « ${s.title} » ?`, undefined, 'Supprimer', true)) {
                        await api.story.removeSecret(s.id)
                        reload()
                      }
                    }}
                  >
                    ×
                  </button>
                </div>
                <textarea className="input" rows={2} placeholder="Détails…" value={s.description} onChange={(e) => saveSecret({ ...s, description: e.target.value })} />
                <div className="secret-who">
                  {ks.map((k) => (
                    <span key={k.id} className={`know-pill ${k.kind}`}>
                      {state.entityById.get(k.entityId)?.name} {k.kind === 'learns' ? 'apprend' : 'utilise'} · <StoryChip id={k.sceneId} />
                      <button className="chip-x" onClick={() => api.story.removeKnowledge(k.id).then(reload)}>
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              </div>
            )
          })}
        </section>

        <section className="knowledge-at">
          <h3 className="section-title">Ce que sait un personnage</h3>
          <div className="row gap wrap">
            <select className="input small" value={charId} onChange={(e) => setCharId(e.target.value)}>
              <option value="">Personnage…</option>
              {characters.map((c) => (
                <option key={c} value={c}>
                  {state.entityById.get(c)?.name}
                </option>
              ))}
            </select>
            {!characters.length && <EntityPicker typeId="character" placeholder="Choisir un personnage…" onPick={setCharId} />}
            <span className="muted small">à la scène</span>
            <select className="input small" value={scene} onChange={(e) => setSceneId(e.target.value)}>
              {scenes.map((e) => (
                <option key={e.node.id} value={e.node.id}>
                  {e.node.title}
                </option>
              ))}
            </select>
          </div>
          {charId && scene && (
            <div className="known-lists">
              <div>
                <h4>✅ Sait</h4>
                {secrets.filter((s) => known.has(s.id)).map((s) => (
                  <div key={s.id} className="known-item">
                    {s.title} <span className="muted small">— appris dans</span> <StoryChip id={known.get(s.id)!} />
                  </div>
                ))}
                {!secrets.some((s) => known.has(s.id)) && <p className="muted small">Rien pour l’instant.</p>}
              </div>
              <div>
                <h4>❔ Ignore</h4>
                {secrets.filter((s) => !known.has(s.id)).map((s) => (
                  <div key={s.id} className="known-item">
                    {s.title}
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
