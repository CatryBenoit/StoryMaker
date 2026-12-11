import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Lifespan, Relation } from '@shared/types'
import { api, assetUrl, errorMessage } from '../api'
import { buildFamilyTree, peopleWithFamily, PERSON_H, PERSON_W } from '../familyLayout'
import { formatDate } from '@shared/calendar'
import { typeLook, useWorkspace, ws } from '../state'
import { ui } from './Dialogs'
import { EntityPicker } from './EntityPicker'

interface View {
  x: number
  y: number
  k: number
}

/** Arbre généalogique construit à partir des relations Parent / Conjoint / Fratrie. */
export function FamilyTree({ focusId }: { focusId?: string }) {
  const state = useWorkspace()
  const [relations, setRelations] = useState<Relation[] | null>(null)
  const [spans, setSpans] = useState<Map<string, Lifespan>>(new Map())
  const [focus, setFocus] = useState<string | null>(focusId ?? null)
  const [view, setView] = useState<View>({ x: 0, y: 0, k: 1 })
  const box = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null)

  useEffect(() => {
    Promise.all([api.relations.list(), api.entities.lifespans()])
      .then(([rels, ls]) => {
        setRelations(rels)
        setSpans(new Map(ls.map((l) => [l.id, l])))
      })
      .catch((err) => ui.toast(errorMessage(err), 'error'))
  }, [state.relationsVersion, state.entities])

  const withFamily = useMemo(
    () => (relations ? peopleWithFamily(relations, state.relationTypeById) : new Set<string>()),
    [relations, state.relationTypeById]
  )

  // Sans personne choisie, on part de la première qui a une famille.
  useEffect(() => {
    if (!focus && withFamily.size) setFocus([...withFamily].find((id) => state.entityById.has(id)) ?? null)
  }, [focus, withFamily, state.entityById])

  const layout = useMemo(() => {
    if (!relations || !focus || !state.entityById.has(focus)) return null
    return buildFamilyTree(focus, relations, state.relationTypeById, (id) => state.entityById.has(id))
  }, [relations, focus, state.relationTypeById, state.entityById])

  const fit = useCallback(() => {
    const el = box.current
    if (!el || !layout) return
    const k = Math.min(1.2, Math.min(el.clientWidth / layout.width, el.clientHeight / layout.height) * 0.95)
    setView({ k, x: (el.clientWidth - layout.width * k) / 2, y: Math.max(10, (el.clientHeight - layout.height * k) / 2) })
  }, [layout])

  useEffect(() => fit(), [fit])

  const onWheel = (e: React.WheelEvent) => {
    const rect = box.current!.getBoundingClientRect()
    const mx = e.clientX - rect.left
    const my = e.clientY - rect.top
    setView((v) => {
      const k = Math.min(3, Math.max(0.1, v.k * (e.deltaY < 0 ? 1.12 : 1 / 1.12)))
      return { k, x: mx - ((mx - v.x) * k) / v.k, y: my - ((my - v.y) * k) / v.k }
    })
  }

  const spouseColor = state.relationTypeById.get('spouse')?.color ?? '#f4a261'
  const parentColor = state.relationTypeById.get('parent')?.color ?? '#e9c46a'

  const years = (id: string) => {
    const l = spans.get(id)
    if (!l) return ''
    // Sur l'arbre, l'année suffit.
    const y = (d: { y: number }) => formatDate({ y: d.y }, state.calendar)
    if (l.birth && l.death) return `${y(l.birth)} – ${y(l.death)}`
    if (l.birth) return `né(e) en ${y(l.birth)}`
    return l.death ? `† ${y(l.death)}` : ''
  }

  return (
    <div className="graph-view">
      <div className="graph-toolbar">
        <h2>🌳 Arbre généalogique</h2>
        <div className="row gap wrap">
          <span className="muted small">Centré sur</span>
          {focus && state.entityById.get(focus) ? <b>{state.entityById.get(focus)!.name}</b> : <span className="muted">—</span>}
          <EntityPicker typeId="character" onPick={setFocus} placeholder="Choisir une personne…" />
          <button className="btn small" onClick={fit}>
            Recentrer
          </button>
          <span className="muted small">
            Construit avec les relations <i>Parent de</i>, <i>Conjoint de</i> et <i>Frère / sœur de</i>. Clic : centrer · double-clic : ouvrir.
          </span>
        </div>
      </div>
      <div
        ref={box}
        className="graph-body tree-canvas"
        onWheel={onWheel}
        onMouseDown={(e) => (drag.current = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y })}
        onMouseMove={(e) => {
          const d = drag.current
          if (d) setView((v) => ({ ...v, x: d.vx + e.clientX - d.x, y: d.vy + e.clientY - d.y }))
        }}
        onMouseUp={() => (drag.current = null)}
        onMouseLeave={() => (drag.current = null)}
      >
        {!layout && relations && (
          <div className="graph-empty">
            {withFamily.size === 0
              ? "Aucun lien familial pour l'instant. Dans la fiche d'un personnage, ajoute une relation « Parent de », « Enfant de », « Conjoint de » ou « Frère / sœur de »."
              : 'Choisis une personne pour afficher son arbre.'}
          </div>
        )}
        {layout && (
          <svg width="100%" height="100%">
            <defs>
              <clipPath id="portrait-clip">
                <circle cx={0} cy={0} r={20} />
              </clipPath>
            </defs>
            <g transform={`translate(${view.x},${view.y}) scale(${view.k})`}>
              {layout.edges.map((e) => (
                <path
                  key={e.id}
                  d={e.points.map((p, i) => `${i ? 'L' : 'M'}${p.x},${p.y}`).join(' ')}
                  fill="none"
                  stroke={e.kind === 'couple' ? spouseColor : parentColor}
                  strokeWidth={2}
                  strokeDasharray={e.inferred ? '6 5' : undefined}
                  opacity={0.85}
                />
              ))}
              {layout.unions.map((u) => (
                <circle key={u.id} cx={u.x} cy={u.y} r={u.virtual ? 3 : 5} fill={u.virtual ? '#9a9cab' : spouseColor} />
              ))}
              {layout.persons.map((p) => {
                const e = state.entityById.get(p.id)
                if (!e) return null
                const look = typeLook(state, e.typeId)
                const isFocus = p.id === focus
                return (
                  <g
                    key={p.id}
                    className="tree-person"
                    transform={`translate(${p.x - PERSON_W / 2},${p.y - PERSON_H / 2})`}
                    onClick={() => setFocus(p.id)}
                    onDoubleClick={() => ws.openEntity(p.id)}
                  >
                    <rect width={PERSON_W} height={PERSON_H} rx={10} fill={isFocus ? '#2c2f3a' : '#1c1d24'} stroke={isFocus ? '#f0c36d' : look.color} strokeWidth={isFocus ? 3 : 1.5} />
                    <g transform={`translate(30,${PERSON_H / 2})`}>
                      <circle r={21} fill="#23252e" stroke={look.color} strokeWidth={1.5} />
                      {e.portrait ? (
                        <image href={assetUrl(e.portrait)} x={-20} y={-20} width={40} height={40} clipPath="url(#portrait-clip)" preserveAspectRatio="xMidYMid slice" />
                      ) : (
                        <text textAnchor="middle" dominantBaseline="central" fontSize={18}>
                          {look.icon}
                        </text>
                      )}
                    </g>
                    <text x={60} y={years(p.id) ? 26 : 35} className="tree-name">
                      {e.name.length > 16 ? `${e.name.slice(0, 15)}…` : e.name}
                    </text>
                    {years(p.id) && (
                      <text x={60} y={44} className="tree-years">
                        {years(p.id)}
                      </text>
                    )}
                    <title>{e.name}</title>
                  </g>
                )
              })}
            </g>
          </svg>
        )}
      </div>
    </div>
  )
}
