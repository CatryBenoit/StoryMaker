import dagre from '@dagrejs/dagre'
import type { Relation, RelationType } from '@shared/types'

// Construction et disposition de l'arbre généalogique.
// Chaque couple (ou parent seul) devient un petit nœud « union » placé entre
// la génération des parents et celle des enfants : la bibliothèque dagre
// range alors naturellement les générations de haut en bas.

export const PERSON_W = 170
export const PERSON_H = 60
const UNION_SIZE = 10

export interface TreePerson {
  id: string
  x: number
  y: number
}

export interface TreeUnion {
  id: string
  x: number
  y: number
  /** Union créée seulement pour regrouper une fratrie dont les parents sont inconnus. */
  virtual: boolean
}

export interface TreeEdge {
  id: string
  kind: 'couple' | 'child'
  /** Lien déduit (frère/sœur rattaché aux parents de sa fratrie). */
  inferred: boolean
  points: { x: number; y: number }[]
}

export interface TreeLayout {
  persons: TreePerson[]
  unions: TreeUnion[]
  edges: TreeEdge[]
  width: number
  height: number
}

interface Union {
  id: string
  parents: string[]
  children: Set<string>
  inferredChildren: Set<string>
  virtual: boolean
}

/** Toutes les personnes reliées à `focusId` par des liens familiaux. */
export function familyComponent(focusId: string, relations: Relation[], types: Map<string, RelationType>, max = 400): Set<string> {
  const adj = new Map<string, string[]>()
  for (const r of relations) {
    if (!types.get(r.typeId)?.family) continue
    adj.set(r.fromId, [...(adj.get(r.fromId) ?? []), r.toId])
    adj.set(r.toId, [...(adj.get(r.toId) ?? []), r.fromId])
  }
  const seen = new Set([focusId])
  const queue = [focusId]
  while (queue.length && seen.size < max) {
    const id = queue.shift()!
    for (const n of adj.get(id) ?? []) {
      if (!seen.has(n)) {
        seen.add(n)
        queue.push(n)
      }
    }
  }
  return seen
}

export function buildFamilyTree(
  focusId: string,
  relations: Relation[],
  types: Map<string, RelationType>,
  exists: (id: string) => boolean
): TreeLayout {
  const rels = relations.filter((r) => exists(r.fromId) && exists(r.toId))
  const people = familyComponent(focusId, rels, types)
  const roleOf = (r: Relation) => types.get(r.typeId)?.family ?? null
  const inTree = (r: Relation) => people.has(r.fromId) && people.has(r.toId)

  // Parents connus de chaque enfant.
  const parentsOf = new Map<string, Set<string>>()
  for (const r of rels) {
    if (roleOf(r) !== 'parent' || !inTree(r)) continue
    const set = parentsOf.get(r.toId) ?? new Set<string>()
    set.add(r.fromId)
    parentsOf.set(r.toId, set)
  }

  const unions = new Map<string, Union>()
  const unionFor = (parents: string[], virtual = false): Union => {
    const key = `u:${[...parents].sort().join('+')}`
    let u = unions.get(key)
    if (!u) {
      u = { id: key, parents: [...parents].sort(), children: new Set(), inferredChildren: new Set(), virtual }
      unions.set(key, u)
    }
    return u
  }

  for (const [child, parents] of parentsOf) unionFor([...parents]).children.add(child)
  for (const r of rels) {
    if (roleOf(r) === 'spouse' && inTree(r)) unionFor([r.fromId, r.toId])
  }

  // Fratries : on regroupe les frères et sœurs (union-find).
  const root = new Map<string, string>()
  const find = (x: string): string => {
    const p = root.get(x) ?? x
    if (p === x) return x
    const r = find(p)
    root.set(x, r)
    return r
  }
  for (const r of rels) {
    if (roleOf(r) === 'sibling' && inTree(r)) root.set(find(r.fromId), find(r.toId))
  }
  const clusters = new Map<string, string[]>()
  for (const id of root.keys()) {
    const c = find(id)
    clusters.set(c, [...(clusters.get(c) ?? []), id])
  }
  for (const [c, members] of clusters) {
    const all = [...new Set([...members, c])]
    const withParents = all.find((m) => parentsOf.has(m))
    if (withParents) {
      // Les frères et sœurs sans parents connus sont rattachés à ceux de la fratrie.
      const u = unionFor([...parentsOf.get(withParents)!])
      for (const m of all) if (!parentsOf.has(m) && !u.children.has(m)) u.inferredChildren.add(m)
    } else {
      const u: Union = { id: `sib:${c}`, parents: [], children: new Set(all), inferredChildren: new Set(), virtual: true }
      unions.set(u.id, u)
    }
  }

  const g = new dagre.graphlib.Graph({ multigraph: false })
  g.setGraph({ rankdir: 'TB', nodesep: 28, ranksep: 34, marginx: 30, marginy: 30 })
  g.setDefaultEdgeLabel(() => ({}))
  for (const id of people) g.setNode(id, { width: PERSON_W, height: PERSON_H })
  for (const u of unions.values()) {
    g.setNode(u.id, { width: UNION_SIZE, height: UNION_SIZE })
    for (const p of u.parents) g.setEdge(p, u.id, { weight: 3, minlen: 1 })
    for (const c of u.children) g.setEdge(u.id, c, { weight: 2, minlen: 1 })
    for (const c of u.inferredChildren) g.setEdge(u.id, c, { weight: 1, minlen: 1 })
  }
  dagre.layout(g)

  const edges: TreeEdge[] = []
  for (const u of unions.values()) {
    for (const p of u.parents) edges.push({ id: `${p}>${u.id}`, kind: 'couple', inferred: false, points: g.edge(p, u.id).points ?? [] })
    for (const c of u.children) edges.push({ id: `${u.id}>${c}`, kind: 'child', inferred: false, points: g.edge(u.id, c).points ?? [] })
    for (const c of u.inferredChildren) edges.push({ id: `${u.id}>${c}`, kind: 'child', inferred: true, points: g.edge(u.id, c).points ?? [] })
  }
  const graph = g.graph()
  return {
    persons: [...people].map((id) => {
      const n = g.node(id)
      return { id, x: n.x, y: n.y }
    }),
    unions: [...unions.values()].map((u) => {
      const n = g.node(u.id)
      return { id: u.id, x: n.x, y: n.y, virtual: u.virtual }
    }),
    edges,
    width: graph.width ?? 0,
    height: graph.height ?? 0
  }
}

/** Personnes qui ont au moins un lien familial. */
export function peopleWithFamily(relations: Relation[], types: Map<string, RelationType>): Set<string> {
  const out = new Set<string>()
  for (const r of relations) {
    if (!types.get(r.typeId)?.family) continue
    out.add(r.fromId)
    out.add(r.toId)
  }
  return out
}
