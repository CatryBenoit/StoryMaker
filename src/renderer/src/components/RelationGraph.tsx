import { useEffect, useMemo, useRef, useState } from 'react'
import cytoscape, { type Core, type ElementDefinition } from 'cytoscape'
import type { Relation } from '@shared/types'
import { api, assetUrl, errorMessage } from '../api'
import { formatPeriod, relationFromSide, typeLook, useWorkspace, ws } from '../state'
import { ui } from './Dialogs'
import { EntityChip } from './EntityPicker'

/** Cadre le graphe sans trop zoomer quand il y a peu de nœuds. */
function fitGraph(c: Core): void {
  c.fit(undefined, 60)
  if (c.zoom() > 1.1) {
    c.zoom(1.1)
    c.center()
  }
}

const isActiveAt = (r: Relation, year: number | null) =>
  year == null || ((r.start == null || r.start <= year) && (r.end == null || r.end >= year))

/** Graphe interactif des relations entre fiches. */
export function RelationGraph({ focusId }: { focusId?: string }) {
  const state = useWorkspace()
  const [relations, setRelations] = useState<Relation[]>([])
  const [hiddenTypes, setHiddenTypes] = useState<Set<string>>(new Set())
  const [factionId, setFactionId] = useState<string>('')
  const [factionMembers, setFactionMembers] = useState<Set<string> | null>(null)
  const [year, setYear] = useState<number | null>(null)
  const [notAlive, setNotAlive] = useState<Set<string>>(new Set())
  const [showLabels, setShowLabels] = useState(false)
  const [selected, setSelected] = useState<string | null>(focusId ?? null)
  const container = useRef<HTMLDivElement>(null)
  const cy = useRef<Core | null>(null)

  useEffect(() => {
    api.relations
      .list()
      .then(setRelations)
      .catch((err) => ui.toast(errorMessage(err), 'error'))
  }, [state.relationsVersion, state.entities.length])

  // Membres de la faction choisie (champ « Faction » des personnages).
  useEffect(() => {
    if (!factionId) {
      setFactionMembers(null)
      return
    }
    api.search.run({ fieldFilters: [{ key: 'faction', op: 'eq', value: factionId }] }).then((res) => {
      setFactionMembers(new Set([factionId, ...res.map((r) => r.entity.id)]))
    })
  }, [factionId, state.entities])

  // À une date donnée, on masque les personnages pas encore nés ou déjà morts.
  useEffect(() => {
    if (year == null) {
      setNotAlive(new Set())
      return
    }
    api.entities.lifespans().then((spans) => {
      const out = spans.filter((l) => (l.birth != null && l.birth.y > year) || (l.death != null && l.death.y < year)).map((l) => l.id)
      setNotAlive(new Set(out))
    })
  }, [year, state.entities])

  const yearRange = useMemo(() => {
    const ys = relations.flatMap((r) => [r.start, r.end]).filter((y): y is number => y != null)
    return ys.length ? { min: Math.min(...ys), max: Math.max(...ys) } : null
  }, [relations])

  const visible = useMemo(() => {
    const ok = (id: string) => state.entityById.has(id) && !notAlive.has(id) && (!factionMembers || factionMembers.has(id))
    return relations.filter((r) => !hiddenTypes.has(r.typeId) && isActiveAt(r, year) && ok(r.fromId) && ok(r.toId))
  }, [relations, hiddenTypes, year, notAlive, factionMembers, state.entityById])

  const elements = useMemo<ElementDefinition[]>(() => {
    const nodeIds = new Set(visible.flatMap((r) => [r.fromId, r.toId]))
    if (focusId && state.entityById.has(focusId)) nodeIds.add(focusId)
    const nodes: ElementDefinition[] = [...nodeIds].map((id) => {
      const e = state.entityById.get(id)!
      const look = typeLook(state, e.typeId)
      return {
        data: { id, label: e.name, color: look.color, ...(e.portrait ? { image: assetUrl(e.portrait) } : {}) }
      }
    })
    const edges: ElementDefinition[] = visible.map((r) => {
      const t = state.relationTypeById.get(r.typeId)
      return {
        data: {
          id: r.id,
          source: r.fromId,
          target: r.toId,
          color: t?.color ?? '#888',
          label: t?.label ?? '',
          directed: t?.inverseLabel ? 1 : 0
        }
      }
    })
    return [...nodes, ...edges]
  }, [visible, state, focusId])

  // Création du graphe (une seule fois).
  useEffect(() => {
    if (!container.current) return
    const instance = cytoscape({
      container: container.current,
      wheelSensitivity: 0.3,
      minZoom: 0.15,
      maxZoom: 3,
      style: [
        {
          selector: 'node',
          style: {
            'background-color': 'data(color)',
            label: 'data(label)',
            color: '#e6e6ea',
            'font-size': 12,
            'font-family': 'Inter, Segoe UI, sans-serif',
            'text-valign': 'bottom',
            'text-margin-y': 6,
            'text-outline-color': '#16171d',
            'text-outline-width': 2,
            width: 38,
            height: 38,
            'border-width': 2,
            'border-color': '#16171d'
          }
        },
        {
          selector: 'node[image]',
          style: { 'background-image': 'data(image)', 'background-fit': 'cover', 'border-color': 'data(color)', 'border-width': 3 }
        },
        {
          selector: 'edge',
          style: {
            width: 2.5,
            'line-color': 'data(color)',
            'curve-style': 'bezier',
            'target-arrow-color': 'data(color)',
            'target-arrow-shape': 'none',
            'font-size': 10,
            color: '#c9cad3',
            'text-outline-color': '#16171d',
            'text-outline-width': 2,
            'text-rotation': 'autorotate'
          }
        },
        { selector: 'edge[directed = 1]', style: { 'target-arrow-shape': 'triangle' } },
        { selector: 'edge.labels', style: { label: 'data(label)' } },
        { selector: 'node.focus', style: { 'border-color': '#f0c36d', 'border-width': 4, width: 48, height: 48 } },
        { selector: '.faded', style: { opacity: 0.15 } }
      ]
    })
    instance.on('tap', 'node', (e) => setSelected(e.target.id()))
    instance.on('dbltap', 'node', (e) => ws.openEntity(e.target.id()))
    instance.on('tap', (e) => {
      if (e.target === instance) setSelected(null)
    })
    cy.current = instance
    return () => instance.destroy()
  }, [])

  // Mise à jour des éléments puis nouvelle disposition.
  useEffect(() => {
    const c = cy.current
    if (!c) return
    c.elements().remove()
    c.add(elements)
    c.layout({
      name: 'cose',
      animate: false,
      randomize: true,
      nodeRepulsion: () => 400000,
      idealEdgeLength: () => 130,
      edgeElasticity: () => 100,
      nodeOverlap: 40,
      gravity: 0.3,
      numIter: 2500,
      componentSpacing: 120,
      padding: 60
    } as cytoscape.LayoutOptions).run()
    fitGraph(c)
  }, [elements])

  // Mise en valeur du voisinage de la fiche sélectionnée (avec les libellés de ses liens).
  useEffect(() => {
    const c = cy.current
    if (!c) return
    c.elements().removeClass('faded focus')
    c.edges().toggleClass('labels', showLabels)
    if (!selected) return
    const node = c.getElementById(selected)
    if (node.empty()) return
    const hood = node.closedNeighborhood()
    c.elements().not(hood).addClass('faded')
    hood.edges().addClass('labels')
    node.addClass('focus')
  }, [selected, elements, showLabels])

  const factions = state.entities.filter((e) => e.typeId === 'faction')
  const selectedEntity = selected ? state.entityById.get(selected) : undefined
  const selectedRelations = selected ? visible.filter((r) => r.fromId === selected || r.toId === selected) : []

  return (
    <div className="graph-view">
      <div className="graph-toolbar">
        <h2>🕸️ Graphe des relations</h2>
        <div className="chips">
          {state.relationTypes.map((t) => (
            <button
              key={t.id}
              className={`chip toggle ${hiddenTypes.has(t.id) ? '' : 'on'}`}
              style={{ borderColor: t.color, color: hiddenTypes.has(t.id) ? undefined : t.color }}
              onClick={() =>
                setHiddenTypes((h) => {
                  const n = new Set(h)
                  if (n.has(t.id)) n.delete(t.id)
                  else n.add(t.id)
                  return n
                })
              }
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="row gap wrap">
          <select className="input small" value={factionId} onChange={(e) => setFactionId(e.target.value)}>
            <option value="">Toutes les factions</option>
            {factions.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
          <span className="muted small">Année</span>
          <input
            className="input small year"
            type="number"
            placeholder="Toutes"
            value={year ?? ''}
            onChange={(e) => setYear(e.target.value === '' ? null : Number(e.target.value))}
          />
          {yearRange && yearRange.min < yearRange.max && (
            <input
              type="range"
              min={yearRange.min}
              max={yearRange.max}
              value={year ?? yearRange.min}
              onChange={(e) => setYear(Number(e.target.value))}
            />
          )}
          {year != null && (
            <button className="link-btn small" onClick={() => setYear(null)}>
              toutes les époques
            </button>
          )}
          <label className="checkbox small">
            <input type="checkbox" checked={showLabels} onChange={(e) => setShowLabels(e.target.checked)} /> Tous les libellés
          </label>
          <button className="btn small" onClick={() => cy.current && fitGraph(cy.current)}>
            Recentrer
          </button>
        </div>
      </div>
      <div className="graph-body">
        <div ref={container} className="graph-canvas" />
        {elements.length === 0 && (
          <div className="graph-empty">
            Aucune relation à afficher. Ajoute des relations depuis la section « Relations » d'une fiche.
          </div>
        )}
        {selectedEntity && (
          <aside className="graph-side">
            <div className="row gap">
              <span className="avatar" style={{ borderColor: typeLook(state, selectedEntity.typeId).color }}>
                {selectedEntity.portrait ? <img src={assetUrl(selectedEntity.portrait)} alt="" /> : typeLook(state, selectedEntity.typeId).icon}
              </span>
              <h3>{selectedEntity.name}</h3>
            </div>
            <div className="graph-side-actions">
              <button className="btn small primary" onClick={() => ws.openEntity(selectedEntity.id)}>
                Ouvrir la fiche
              </button>
              {selectedEntity.typeId === 'character' && (
                <button className="btn small" onClick={() => ws.show({ kind: 'family', focusId: selectedEntity.id })}>
                  🌳 Arbre
                </button>
              )}
            </div>
            {selectedRelations.map((r) => {
              const { label, otherId } = relationFromSide(r, state.relationTypeById.get(r.typeId), selectedEntity.id)
              return (
                <div key={r.id} className="graph-side-rel">
                  <span style={{ color: state.relationTypeById.get(r.typeId)?.color }}>{label}</span>
                  <EntityChip id={otherId} />
                  {formatPeriod(r.start, r.end) && <span className="muted small">{formatPeriod(r.start, r.end)}</span>}
                </div>
              )
            })}
            <p className="muted small">Double-clic sur un nœud pour ouvrir sa fiche.</p>
          </aside>
        )}
      </div>
    </div>
  )
}
