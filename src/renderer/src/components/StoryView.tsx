import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Entity, Knowledge, RichNode, Secret, StoryKind, StoryNode, StoryNodeFull, StoryPatch, Thread, ThreadBeat } from '@shared/types'
import { STATUS_LABEL, STATUSES, STORY_KIND_ICON, STORY_KIND_LABEL, STORY_TEMPLATES, childKind, childrenMap } from '@shared/story'
import { ageAt, asWorldDate, formatDate } from '@shared/calendar'
import { api, assetUrl, errorMessage } from '../api'
import { typeLook, useWorkspace, ws } from '../state'
import { DateInput } from './DateInput'
import { ui } from './Dialogs'
import { EntityChip, EntityPicker } from './EntityPicker'
import { RichEditor } from './RichEditor'
import { AiButtons } from './AiView'

const BEAT_LABEL = { setup: 'Mise en place', development: 'Développement', payoff: 'Résolution' } as const
const KNOW_LABEL = { learns: 'apprend', uses: 'utilise' } as const

/** Total de mots d'un élément et de ses descendants. */
export function totalWords(id: string, kids: Map<string, StoryNode[]>, self?: StoryNode): number {
  let sum = self?.words ?? 0
  for (const c of kids.get(id) ?? []) sum += totalWords(c.id, kids, c)
  return sum
}

/** Création d'un élément à côté ou dans la sélection. */
export async function addStoryNode(kind: StoryKind, selected: StoryNode | undefined, title?: string): Promise<StoryNode | null> {
  const name = title ?? (await ui.prompt(`Nouveau : ${STORY_KIND_LABEL[kind].toLowerCase()}`, '', 'Titre'))
  if (!name) return null
  // Dans la sélection si elle peut le contenir, sinon juste après elle.
  let parentId: string | null = null
  let afterId: string | null = null
  if (selected) {
    if (selected.kind !== 'scene' && (kind !== 'book' || selected.kind === 'branch')) parentId = selected.id
    else {
      parentId = selected.parentId
      afterId = selected.id
    }
  }
  try {
    const n = await api.story.create(parentId, kind, name, afterId)
    await ws.reloadStory()
    ws.openStory(n.id)
    return n
  } catch (err) {
    ui.toast(errorMessage(err), 'error')
    return null
  }
}

/** Manuscrit : plan à gauche, élément sélectionné à droite. */
export function StoryView({ id }: { id?: string }) {
  const state = useWorkspace()
  const kids = useMemo(() => childrenMap(state.story), [state.story])
  const selected = id ? state.storyById.get(id) : undefined
  const total = useMemo(() => totalWords('', kids), [kids])

  const applyTemplate = async () => {
    const choice = await ui.choose(
      'Appliquer un modèle de structure',
      <p>
        Les étapes du modèle seront ajoutées {selected && selected.kind !== 'scene' ? <>dans « {selected.title} »</> : 'à la racine du manuscrit'}, comme{' '}
        {childKind(selected && selected.kind !== 'scene' ? selected.kind : null) === 'scene' ? 'scènes' : 'chapitres'}, avec un résumé de chaque étape.
      </p>,
      [...STORY_TEMPLATES.map((t) => ({ label: `${t.name} (${t.beats.length})`, value: t.id })), { label: 'Annuler', value: '' }]
    )
    if (!choice) return
    try {
      await api.story.applyTemplate(selected && selected.kind !== 'scene' ? selected.id : null, choice)
      await ws.reloadStory()
      ui.toast('Modèle appliqué')
    } catch (err) {
      ui.toast(errorMessage(err), 'error')
    }
  }

  return (
    <div className="story-view">
      <aside className="story-outline">
        <div className="outline-head">
          <div className="row space">
            <h2>✍️ Manuscrit</h2>
            <span className="muted small">{total.toLocaleString('fr')} mots</span>
          </div>
          <div className="row gap wrap">
            <button className="btn small" onClick={() => addStoryNode('book', selected)}>
              + Tome
            </button>
            <button className="btn small" onClick={() => addStoryNode('chapter', selected)}>
              + Chapitre
            </button>
            <button className="btn small" onClick={() => addStoryNode('scene', selected)}>
              + Scène
            </button>
            <button className="btn small ghost" onClick={applyTemplate} title="Trois actes, Voyage du héros, Save the Cat, Kishōtenketsu">
              Modèle…
            </button>
          </div>
        </div>
        <div className="outline-tree">
          {state.story.length === 0 ? (
            <div className="outline-empty muted small">
              <p>Le manuscrit est vide.</p>
              <p>Ajoute un tome, un chapitre ou une scène, ou pars d'un modèle de structure.</p>
            </div>
          ) : (
            <OutlineLevel parentId={null} kids={kids} selectedId={id} depth={0} />
          )}
        </div>
      </aside>
      <main className="story-main">
        {selected ? (
          <StoryNodeEditor key={selected.id} id={selected.id} />
        ) : (
          <div className="empty-state">
            <div className="big-icon">✍️</div>
            <h2>Écriture</h2>
            <p className="muted">Choisis un élément dans le plan, ou crée ton premier chapitre.</p>
          </div>
        )}
      </main>
    </div>
  )
}

// ───────────── Plan (arborescence avec glisser-déposer) ─────────────

let dragged: string | null = null

function OutlineLevel({ parentId, kids, selectedId, depth }: { parentId: string | null; kids: Map<string, StoryNode[]>; selectedId?: string; depth: number }) {
  const list = kids.get(parentId ?? '') ?? []
  return (
    <>
      {list.map((n) => (
        <OutlineRow key={n.id} node={n} kids={kids} selectedId={selectedId} depth={depth} />
      ))}
    </>
  )
}

function OutlineRow({ node, kids, selectedId, depth }: { node: StoryNode; kids: Map<string, StoryNode[]>; selectedId?: string; depth: number }) {
  const [open, setOpen] = useState(true)
  const [drop, setDrop] = useState<'before' | 'after' | 'inside' | null>(null)
  const children = kids.get(node.id) ?? []
  const words = totalWords(node.id, kids, node)

  const zone = (e: React.DragEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const y = (e.clientY - r.top) / r.height
    if (node.kind !== 'scene' && y > 0.3 && y < 0.7) return 'inside'
    return y < 0.5 ? 'before' : 'after'
  }

  const onDrop = async (e: React.DragEvent) => {
    e.preventDefault()
    const where = zone(e)
    setDrop(null)
    const moving = dragged
    dragged = null
    if (!moving || moving === node.id) return
    let parentId: string | null
    let index: number
    if (where === 'inside') {
      parentId = node.id
      index = children.filter((c) => c.id !== moving).length
    } else {
      parentId = node.parentId
      const sibs = (kids.get(node.parentId ?? '') ?? []).filter((c) => c.id !== moving)
      index = sibs.findIndex((c) => c.id === node.id) + (where === 'after' ? 1 : 0)
    }
    try {
      await api.story.move(moving, parentId, index)
      await ws.reloadStory()
    } catch (err) {
      ui.toast(errorMessage(err), 'error')
    }
  }

  return (
    <div className="outline-node">
      <div
        className={`outline-row kind-${node.kind} ${selectedId === node.id ? 'active' : ''} ${drop ? `drop-${drop}` : ''}`}
        style={{ paddingLeft: 8 + depth * 16 }}
        draggable
        onDragStart={(e) => {
          dragged = node.id
          e.dataTransfer.effectAllowed = 'move'
          e.dataTransfer.setData('text/plain', node.id)
        }}
        onDragOver={(e) => {
          if (!dragged || dragged === node.id) return
          e.preventDefault()
          setDrop(zone(e))
        }}
        onDragLeave={() => setDrop(null)}
        onDrop={onDrop}
        onClick={() => ws.openStory(node.id)}
      >
        {children.length > 0 ? (
          <button
            className="outline-toggle"
            onClick={(e) => {
              e.stopPropagation()
              setOpen((o) => !o)
            }}
          >
            {open ? '▾' : '▸'}
          </button>
        ) : (
          <span className="outline-toggle" />
        )}
        <span className="outline-icon">{STORY_KIND_ICON[node.kind]}</span>
        <span className="outline-title">{node.title}</span>
        {node.kind === 'scene' && <span className={`status-dot status-${node.status}`} title={STATUS_LABEL[node.status]} />}
        {words > 0 && <span className="outline-words">{words >= 1000 ? `${(words / 1000).toFixed(1)}k` : words}</span>}
      </div>
      {open && children.length > 0 && <OutlineLevel parentId={node.id} kids={kids} selectedId={selectedId} depth={depth + 1} />}
    </div>
  )
}

// ───────────── Éditeur d'un élément ─────────────

type SaveState = 'saved' | 'dirty' | 'saving' | 'error'

function StoryNodeEditor({ id }: { id: string }) {
  const state = useWorkspace()
  const [node, setNode] = useState<StoryNodeFull | null>(null)
  const [saveState, setSaveState] = useState<SaveState>('saved')
  const pending = useRef<StoryPatch>({})
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const kids = useMemo(() => childrenMap(state.story), [state.story])

  useEffect(() => {
    api.story
      .get(id)
      .then(setNode)
      .catch((err) => ui.toast(errorMessage(err), 'error'))
  }, [id])

  const flush = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    const patch = pending.current
    if (!Object.keys(patch).length) return
    pending.current = {}
    setSaveState('saving')
    try {
      const saved = await api.story.update(id, patch)
      ws.upsertStory(saved)
      setNode((n) => (n ? { ...n, words: saved.words, mentions: saved.mentions } : n))
      setSaveState(Object.keys(pending.current).length ? 'dirty' : 'saved')
    } catch (err) {
      pending.current = { ...patch, ...pending.current }
      setSaveState('error')
      ui.toast(errorMessage(err), 'error')
    }
  }, [id])
  const flushRef = useRef(flush)
  flushRef.current = flush
  useEffect(() => () => void flushRef.current(), [])

  const change = useCallback((patch: StoryPatch) => {
    setNode((n) => (n ? ({ ...n, ...patch } as StoryNodeFull) : n))
    pending.current = { ...pending.current, ...patch }
    setSaveState('dirty')
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => flushRef.current(), 600)
  }, [])
  const onContent = useCallback((content: RichNode) => change({ content }), [change])

  if (!node) return <div className="loading">Chargement…</div>
  const isScene = node.kind === 'scene'
  const children = kids.get(node.id) ?? []
  const words = isScene ? node.words : totalWords(node.id, kids, node)

  const remove = async () => {
    const ok = await ui.confirm(
      `Supprimer « ${node.title} » ?`,
      children.length ? 'Tout ce qu’il contient sera supprimé aussi.' : 'Le texte sera supprimé définitivement.',
      'Supprimer',
      true
    )
    if (!ok) return
    await api.story.remove(node.id)
    await ws.reloadStory()
    ws.openStory(node.parentId ?? undefined)
  }

  const makeBranches = async () => {
    const a = await ui.prompt('Embranchement après cet élément — nom de la première branche (la suite actuelle y sera rangée)', 'Version A')
    if (!a) return
    const b = await ui.prompt('Nom de la seconde branche', 'Version B')
    if (!b) return
    try {
      const made = await api.story.branch(node.id, [a, b])
      await ws.reloadStory()
      ws.openStory(made[1].id)
      ui.toast('Embranchement créé')
    } catch (err) {
      ui.toast(errorMessage(err), 'error')
    }
  }

  const addSiblingBranch = async () => {
    const name = await ui.prompt('Nom de la nouvelle branche', '')
    if (!name) return
    const n = await api.story.create(node.parentId, 'branch', name, node.id)
    await ws.reloadStory()
    ws.openStory(n.id)
  }

  const goal = node.wordGoal ?? 0
  const progress = goal ? Math.min(1, words / goal) : 0

  return (
    <div className="story-editor-wrap">
      <div className="story-editor">
        <div className="story-head">
          <div className="row space">
            <span className="story-kind">
              {STORY_KIND_ICON[node.kind]}{' '}
              <select className="kind-select" value={node.kind} onChange={(e) => change({ kind: e.target.value as StoryKind })}>
                {(Object.keys(STORY_KIND_LABEL) as StoryKind[]).map((k) => (
                  <option key={k} value={k}>
                    {STORY_KIND_LABEL[k]}
                  </option>
                ))}
              </select>
              <Breadcrumb node={node} />
            </span>
            <span className="row gap">
              <span className={`save-state ${saveState}`}>
                {saveState === 'saved' ? '✓ Enregistré' : saveState === 'saving' ? 'Enregistrement…' : saveState === 'error' ? 'Erreur' : '…'}
              </span>
              <button className="link-btn small danger-text" onClick={remove}>
                Supprimer
              </button>
            </span>
          </div>
          <input className="story-title" value={node.title} onChange={(e) => (ws.upsertStory({ ...node, title: e.target.value }), change({ title: e.target.value }))} />
          <textarea
            className="input story-summary"
            rows={2}
            placeholder={isScene ? 'Résumé de la scène : ce qui s’y passe, ce qui change…' : 'Résumé, intention, notes de structure…'}
            value={node.summary}
            onChange={(e) => change({ summary: e.target.value })}
          />
          {isScene && (
            <div className="scene-meta">
              <label className="meta-item">
                <span className="field-label">Statut</span>
                <select className="input small" value={node.status} onChange={(e) => change({ status: e.target.value as StoryNode['status'] })}>
                  {STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {STATUS_LABEL[s]}
                    </option>
                  ))}
                </select>
              </label>
              <div className="meta-item">
                <span className="field-label">Date dans le monde</span>
                <DateInput compact value={node.storyDate} onChange={(d) => change({ storyDate: d })} />
              </div>
              <div className="meta-item">
                <span className="field-label">Lieu</span>
                {node.locationId ? (
                  <EntityChip id={node.locationId} onRemove={() => change({ locationId: null })} />
                ) : (
                  <EntityPicker typeId="place" placeholder="Choisir un lieu…" onPick={(x) => change({ locationId: x })} />
                )}
              </div>
              <div className="meta-item">
                <span className="field-label">Point de vue</span>
                {node.povId ? (
                  <EntityChip id={node.povId} onRemove={() => change({ povId: null })} />
                ) : (
                  <EntityPicker typeId="character" placeholder="Personnage…" onPick={(x) => change({ povId: x })} />
                )}
              </div>
              <div className="meta-item wide">
                <span className="field-label">Personnages présents</span>
                <div className="chips">
                  {node.present.map((p) => (
                    <EntityChip key={p} id={p} onRemove={() => change({ present: node.present.filter((x) => x !== p) })} />
                  ))}
                  <EntityPicker typeId="character" exclude={node.present} placeholder="Ajouter…" onPick={(x) => change({ present: [...node.present, x] })} />
                </div>
              </div>
            </div>
          )}
          <div className="row gap wrap story-actions">
            {node.kind !== 'scene' && (
              <>
                <button className="btn small" onClick={() => addStoryNode(childKind(node.kind), node)}>
                  + {STORY_KIND_LABEL[childKind(node.kind)]} dedans
                </button>
                {childKind(node.kind) === 'chapter' && (
                  <button className="btn small ghost" onClick={() => addStoryNode('scene', node)}>
                    + Scène dedans
                  </button>
                )}
              </>
            )}
            <button className="btn small ghost" onClick={makeBranches} title="L'histoire se sépare en deux versions après cet élément">
              🔀 Embrancher après
            </button>
            {node.kind === 'branch' && (
              <button className="btn small ghost" onClick={addSiblingBranch}>
                + Branche alternative
              </button>
            )}
            <button className="btn small ghost" onClick={() => ws.show({ kind: 'storyGraph' })}>
              Graphe de l'histoire
            </button>
            <AiButtons target={{ kind: 'story', id: node.id }} suggest="twist" />
          </div>
        </div>

        {!isScene && children.length > 0 && (
          <div className="story-children">
            {children.map((c) => (
              <button key={c.id} className="child-card" onClick={() => ws.openStory(c.id)}>
                <div className="row space">
                  <span>
                    {STORY_KIND_ICON[c.kind]} <b>{c.title}</b>
                  </span>
                  <span className="muted small">
                    {c.kind === 'scene' && <span className={`status-pill status-${c.status}`}>{STATUS_LABEL[c.status]}</span>} {totalWords(c.id, kids, c)} mots
                  </span>
                </div>
                {c.summary && <div className="muted small child-summary">{c.summary}</div>}
              </button>
            ))}
          </div>
        )}

        <RichEditor
          value={node.content}
          onChange={onContent}
          placeholder={isScene ? 'Écris la scène… tape @ pour citer un personnage, un lieu, un objet.' : 'Notes… tape @ pour lier une fiche.'}
        />

        <div className="word-goal">
          <span>
            <b>{words.toLocaleString('fr')}</b> mot{words > 1 ? 's' : ''}
            {goal > 0 && <span className="muted"> / {goal.toLocaleString('fr')}</span>}
          </span>
          {goal > 0 && (
            <div className="goal-bar">
              <div className="goal-fill" style={{ width: `${progress * 100}%` }} />
            </div>
          )}
          <label className="row gap small muted">
            Objectif
            <input
              className="input small goal-input"
              type="number"
              min={0}
              step={100}
              value={node.wordGoal ?? ''}
              placeholder="—"
              onChange={(e) => change({ wordGoal: e.target.value ? Number(e.target.value) : null })}
            />
          </label>
        </div>
      </div>
      {isScene && <SceneSidePanel node={node} />}
    </div>
  )
}

function Breadcrumb({ node }: { node: StoryNode }) {
  const state = useWorkspace()
  const chain: StoryNode[] = []
  let cur = node.parentId ? state.storyById.get(node.parentId) : undefined
  for (let i = 0; cur && i < 20; i++) {
    chain.unshift(cur)
    cur = cur.parentId ? state.storyById.get(cur.parentId) : undefined
  }
  return (
    <span className="breadcrumb">
      {chain.map((c) => (
        <button key={c.id} className="link-btn small" onClick={() => ws.openStory(c.id)}>
          {c.title}
        </button>
      ))}
    </span>
  )
}

// ───────────── Panneau latéral d'une scène ─────────────

function SceneSidePanel({ node }: { node: StoryNodeFull }) {
  const state = useWorkspace()
  const ids = useMemo(
    () => [...new Set([...(node.povId ? [node.povId] : []), ...node.present, ...(node.locationId ? [node.locationId] : []), ...node.mentions])],
    [node.povId, node.present, node.locationId, node.mentions]
  )
  const [threads, setThreads] = useState<Thread[]>([])
  const [beats, setBeats] = useState<ThreadBeat[]>([])
  const [secrets, setSecrets] = useState<Secret[]>([])
  const [knowledge, setKnowledge] = useState<Knowledge[]>([])

  const reload = useCallback(() => {
    Promise.all([api.story.threads(), api.story.beats(), api.story.secrets(), api.story.knowledge()]).then(([t, b, s, k]) => {
      setThreads(t)
      setBeats(b.filter((x) => x.sceneId === node.id))
      setSecrets(s)
      setKnowledge(k.filter((x) => x.sceneId === node.id))
    })
  }, [node.id])
  useEffect(() => reload(), [reload])

  const addBeat = async () => {
    if (!threads.length) {
      ui.toast('Crée d’abord un fil narratif (vue « Fils narratifs »)')
      return
    }
    const threadId = await ui.choose('Fil narratif', 'Quel fil avance dans cette scène ?', threads.map((t) => ({ label: t.name, value: t.id })))
    if (!threadId) return
    const kind = await ui.choose('Type de moment', null, [
      { label: 'Mise en place (setup)', value: 'setup' },
      { label: 'Développement', value: 'development' },
      { label: 'Résolution (payoff)', value: 'payoff' }
    ])
    if (!kind) return
    await api.story.saveBeat({ id: '', threadId, sceneId: node.id, kind: kind as ThreadBeat['kind'], note: '' })
    reload()
  }

  const addKnowledge = async () => {
    if (!secrets.length) {
      ui.toast('Crée d’abord un secret (vue « Qui sait quoi »)')
      return
    }
    const chars = [...new Set([...(node.povId ? [node.povId] : []), ...node.present])]
    if (!chars.length) {
      ui.toast('Ajoute d’abord des personnages présents dans la scène')
      return
    }
    const entityId = await ui.choose('Personnage', null, chars.map((c) => ({ label: state.entityById.get(c)?.name ?? '?', value: c })))
    if (!entityId) return
    const kind = await ui.choose('Dans cette scène, le personnage…', null, [
      { label: 'apprend le secret', value: 'learns' },
      { label: 'utilise / évoque le secret', value: 'uses' }
    ])
    if (!kind) return
    const secretId = await ui.choose('Quel secret ?', null, secrets.map((s) => ({ label: s.title, value: s.id })))
    if (!secretId) return
    await api.story.saveKnowledge({ id: '', secretId, entityId, sceneId: node.id, kind: kind as Knowledge['kind'], note: '' })
    reload()
  }

  return (
    <aside className="scene-side">
      <h3 className="section-title">Dans cette scène</h3>
      {ids.length === 0 && <p className="muted small">Les fiches citées avec @, le lieu et les personnages présents s'afficheront ici.</p>}
      {ids.map((x) => (
        <MiniCard key={x} id={x} role={x === node.povId ? 'Point de vue' : x === node.locationId ? 'Lieu' : node.present.includes(x) ? 'Présent' : 'Cité'} at={node.storyDate} />
      ))}

      <h3 className="section-title row space">
        Fils narratifs
        <button className="link-btn small" onClick={addBeat}>
          + ajouter
        </button>
      </h3>
      {beats.length === 0 && <p className="muted small">Aucun fil ne passe par cette scène.</p>}
      {beats.map((b) => {
        const t = threads.find((x) => x.id === b.threadId)
        return (
          <div key={b.id} className="beat-row" style={{ borderColor: t?.color }}>
            <div className="row space">
              <b>{t?.name}</b>
              <button className="chip-x" onClick={() => api.story.removeBeat(b.id).then(reload)}>
                ×
              </button>
            </div>
            <select className="input small" value={b.kind} onChange={(e) => api.story.saveBeat({ ...b, kind: e.target.value as ThreadBeat['kind'] }).then(reload)}>
              {Object.entries(BEAT_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>
        )
      })}

      <h3 className="section-title row space">
        Secrets
        <button className="link-btn small" onClick={addKnowledge}>
          + ajouter
        </button>
      </h3>
      {knowledge.length === 0 && <p className="muted small">Personne n'apprend ni n'utilise de secret ici.</p>}
      {knowledge.map((k) => (
        <div key={k.id} className="know-row">
          <span>
            <b>{state.entityById.get(k.entityId)?.name ?? '?'}</b> {KNOW_LABEL[k.kind]} « {secrets.find((s) => s.id === k.secretId)?.title} »
          </span>
          <button className="chip-x" onClick={() => api.story.removeKnowledge(k.id).then(reload)}>
            ×
          </button>
        </div>
      ))}
    </aside>
  )
}

/** Version courte d'une fiche : portrait, type et quelques champs. */
function MiniCard({ id, role, at }: { id: string; role: string; at: StoryNode['storyDate'] }) {
  const state = useWorkspace()
  const summary = state.entityById.get(id)
  const [full, setFull] = useState<Entity | null>(null)
  useEffect(() => {
    api.entities.get(id).then(setFull)
  }, [id, summary?.updatedAt])
  if (!summary) return null
  const look = typeLook(state, summary.typeId)
  const type = summary.typeId ? state.typeById.get(summary.typeId) : undefined
  const facts: string[] = []
  for (const f of type?.fields ?? []) {
    if (facts.length >= 3 || !full) break
    const v = full.fields[f.key]
    if (v == null || v === '' || (Array.isArray(v) && !v.length)) continue
    if (f.kind === 'text' || f.kind === 'select' || f.kind === 'number') facts.push(`${f.label} : ${typeof v === 'object' ? '…' : String(v)}`)
    else if (f.kind === 'date') facts.push(`${f.label} : ${formatDate(asWorldDate(v), state.calendar)}`)
    else if (f.kind === 'link' && typeof v === 'string') facts.push(`${f.label} : ${state.entityById.get(v)?.name ?? '?'}`)
  }
  const birth = asWorldDate(full?.fields.birth)
  const age = at && birth ? ageAt(birth, at, state.calendar) : null
  if (age != null && age >= 0) facts.unshift(`${age} an${age > 1 ? 's' : ''} à ce moment`)
  return (
    <button className="mini-card" onClick={() => ws.openEntity(id)} style={{ borderColor: look.color }}>
      <span className="mini-portrait" style={{ background: look.color }}>
        {summary.portrait ? <img src={assetUrl(summary.portrait)} alt="" /> : look.icon}
      </span>
      <span className="grow">
        <span className="row space">
          <b>{summary.name}</b>
          <span className="muted small">{role}</span>
        </span>
        {facts.map((f) => (
          <span key={f} className="mini-fact">
            {f}
          </span>
        ))}
      </span>
    </button>
  )
}
