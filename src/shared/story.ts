import type { Knowledge, StoryKind, StoryNode } from './types'

// Ordre de lecture du manuscrit, en tenant compte des branches.
// Deux branches sœurs sont deux versions de la même suite : une scène d'une
// branche ne « voit » pas les scènes de l'autre.

export const STORY_KIND_LABEL: Record<StoryKind, string> = {
  book: 'Tome',
  part: 'Partie',
  chapter: 'Chapitre',
  scene: 'Scène',
  branch: 'Branche'
}

export const STORY_KIND_ICON: Record<StoryKind, string> = {
  book: '📚',
  part: '📑',
  chapter: '📖',
  scene: '🎬',
  branch: '🔀'
}

export const STATUS_LABEL = { idea: 'Idée', draft: 'Brouillon', review: 'Relecture', done: 'Terminé' } as const
export const STATUSES = ['idea', 'draft', 'review', 'done'] as const

/** Enfants de chaque parent (clé '' pour la racine), triés. */
export function childrenMap(nodes: StoryNode[]): Map<string, StoryNode[]> {
  const map = new Map<string, StoryNode[]>()
  for (const n of nodes) {
    const k = n.parentId ?? ''
    const list = map.get(k) ?? []
    list.push(n)
    map.set(k, list)
  }
  for (const list of map.values()) list.sort((a, b) => a.sort - b.sort)
  return map
}

export interface ReadingEntry {
  node: StoryNode
  index: number
  /** Branches qui contiennent cet élément (de la plus haute à la plus basse). */
  branches: string[]
  /** Ancêtres, du plus haut au parent direct. */
  ancestors: string[]
}

/** Parcours de tout le manuscrit dans l'ordre de lecture (toutes branches confondues). */
export function readingOrder(nodes: StoryNode[]): ReadingEntry[] {
  const kids = childrenMap(nodes)
  const out: ReadingEntry[] = []
  const walk = (parent: string, branches: string[], ancestors: string[]) => {
    for (const n of kids.get(parent) ?? []) {
      out.push({ node: n, index: out.length, branches, ancestors })
      walk(n.id, n.kind === 'branch' ? [...branches, n.id] : branches, [...ancestors, n.id])
    }
  }
  walk('', [], [])
  return out
}

/** `a` se lit avant `b` sur le même chemin de lecture (pas dans une branche parallèle). */
export function precedes(a: ReadingEntry, b: ReadingEntry): boolean {
  if (a.index >= b.index) return false
  return a.branches.every((br) => b.branches.includes(br) || b.node.id === br)
}

/** Scènes lues avant `sceneId` sur son chemin, puis la scène elle-même. */
export function pathTo(order: ReadingEntry[], sceneId: string): ReadingEntry[] {
  const target = order.find((e) => e.node.id === sceneId)
  if (!target) return []
  return order.filter((e) => e === target || precedes(e, target))
}

/** Ce qu'un personnage sait au moment d'une scène (inclus ce qu'il y apprend). */
export function knownAt(order: ReadingEntry[], knowledge: Knowledge[], entityId: string, sceneId: string): Map<string, string> {
  const path = new Set(pathTo(order, sceneId).map((e) => e.node.id))
  const known = new Map<string, string>()
  const byId = new Map(order.map((e) => [e.node.id, e]))
  const learned = knowledge
    .filter((k) => k.entityId === entityId && k.kind === 'learns' && path.has(k.sceneId))
    .sort((a, b) => (byId.get(a.sceneId)?.index ?? 0) - (byId.get(b.sceneId)?.index ?? 0))
  for (const k of learned) if (!known.has(k.secretId)) known.set(k.secretId, k.sceneId)
  return known
}

export interface FlowNode {
  id: string
  label: string
  kind: StoryKind
}

/**
 * Graphe de l'histoire : les chapitres (et scènes hors chapitre) reliés dans l'ordre,
 * avec une bifurcation à chaque groupe de branches.
 */
export function storyFlow(nodes: StoryNode[]): { nodes: FlowNode[]; edges: [string, string][] } {
  const kids = childrenMap(nodes)
  const outNodes: FlowNode[] = []
  const edges: [string, string][] = []
  const link = (from: string[], to: string) => from.forEach((f) => edges.push([f, to]))

  const flow = (parent: string, incoming: string[]): string[] => {
    const list = kids.get(parent) ?? []
    let cur = incoming
    for (let i = 0; i < list.length; i++) {
      const n = list[i]
      if (n.kind === 'branch') {
        // Groupe de branches sœurs consécutives : chacune part du même point.
        const group: StoryNode[] = []
        while (i < list.length && list[i].kind === 'branch') group.push(list[i++])
        i--
        const outs: string[] = []
        for (const b of group) {
          outNodes.push({ id: b.id, label: b.title, kind: 'branch' })
          link(cur, b.id)
          outs.push(...flow(b.id, [b.id]))
        }
        cur = outs
      } else if (n.kind === 'chapter' || n.kind === 'scene') {
        outNodes.push({ id: n.id, label: n.title, kind: n.kind })
        link(cur, n.id)
        cur = [n.id]
        // Une scène peut contenir… rien ; un chapitre peut contenir des branches internes.
        if (n.kind === 'chapter' && (kids.get(n.id) ?? []).some((c) => c.kind === 'branch' || c.kind === 'chapter')) {
          cur = flow(n.id, cur)
        }
      } else {
        cur = flow(n.id, cur)
      }
    }
    return cur
  }
  flow('', [])
  return { nodes: outNodes, edges }
}

/** Nombre de mots d'un texte brut. */
export function countWords(text: string): number {
  return text.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu)?.length ?? 0
}

// ───────────── Modèles de structure ─────────────

export interface StoryTemplate {
  id: string
  name: string
  description: string
  beats: { title: string; summary: string }[]
}

export const STORY_TEMPLATES: StoryTemplate[] = [
  {
    id: 'three-acts',
    name: 'Trois actes',
    description: 'Exposition, confrontation, résolution.',
    beats: [
      { title: 'Acte I — Exposition', summary: 'Présenter le monde ordinaire, le héros et ce qui lui manque.' },
      { title: 'Élément déclencheur', summary: "L'événement qui bouleverse l'équilibre." },
      { title: 'Premier tournant', summary: 'Le héros s’engage : impossible de revenir en arrière.' },
      { title: 'Acte II — Confrontation', summary: 'Obstacles de plus en plus forts, alliés et ennemis se révèlent.' },
      { title: 'Point central', summary: 'Révélation ou retournement qui change la nature du conflit.' },
      { title: 'Second tournant', summary: 'Le moment le plus sombre : tout semble perdu.' },
      { title: 'Acte III — Résolution', summary: 'Affrontement final et conséquences.' },
      { title: 'Dénouement', summary: 'Le nouvel équilibre : ce qui a changé.' }
    ]
  },
  {
    id: 'hero-journey',
    name: 'Voyage du héros',
    description: 'Les 12 étapes du monomythe.',
    beats: [
      { title: 'Le monde ordinaire', summary: 'Le héros dans son quotidien, avant l’aventure.' },
      { title: "L'appel de l'aventure", summary: 'Un problème ou une occasion se présente.' },
      { title: "Le refus de l'appel", summary: 'Le héros hésite, a peur ou refuse.' },
      { title: 'La rencontre du mentor', summary: 'Un guide lui donne conseil, objet ou courage.' },
      { title: 'Le passage du seuil', summary: 'Il quitte le monde connu.' },
      { title: 'Épreuves, alliés et ennemis', summary: 'Il apprend les règles du nouveau monde.' },
      { title: "L'approche de la caverne", summary: 'Préparatifs avant l’épreuve centrale.' },
      { title: "L'épreuve suprême", summary: 'Face à la mort ou à sa plus grande peur.' },
      { title: 'La récompense', summary: 'Il obtient ce qu’il cherchait.' },
      { title: 'Le chemin du retour', summary: 'Les conséquences le poursuivent.' },
      { title: 'La résurrection', summary: 'Dernière épreuve qui le transforme.' },
      { title: "Le retour avec l'élixir", summary: 'Il rentre changé, porteur de ce qu’il a gagné.' }
    ]
  },
  {
    id: 'save-the-cat',
    name: 'Save the Cat',
    description: 'Les 15 temps de Blake Snyder.',
    beats: [
      { title: "Image d'ouverture", summary: 'Un instantané du héros avant le changement.' },
      { title: 'Thème énoncé', summary: 'Quelqu’un formule (sans le savoir) la leçon de l’histoire.' },
      { title: 'Mise en place', summary: 'Le monde, les personnages, ce qui doit être réparé.' },
      { title: 'Catalyseur', summary: "L'événement qui lance l'histoire." },
      { title: 'Débat', summary: 'Le héros hésite sur la voie à suivre.' },
      { title: "Entrée dans l'acte II", summary: 'Il choisit et entre dans un monde nouveau.' },
      { title: 'Intrigue B', summary: 'Une relation qui portera le thème.' },
      { title: 'Fun and games', summary: 'La promesse du concept : ce que le lecteur est venu voir.' },
      { title: 'Point central', summary: 'Fausse victoire ou fausse défaite ; les enjeux montent.' },
      { title: 'Les méchants se rapprochent', summary: 'Pressions extérieures et doutes intérieurs.' },
      { title: 'Tout est perdu', summary: 'Le point le plus bas, souvent une « mort ».' },
      { title: "Nuit noire de l'âme", summary: 'Le héros touche le fond… et comprend.' },
      { title: "Entrée dans l'acte III", summary: 'La solution vient du mélange des intrigues A et B.' },
      { title: 'Final', summary: 'Le héros applique la leçon et triomphe (ou non).' },
      { title: 'Image finale', summary: "Le miroir de l'image d'ouverture : la preuve du changement." }
    ]
  },
  {
    id: 'kishotenketsu',
    name: 'Kishōtenketsu',
    description: 'Structure en quatre temps, sans conflit obligatoire.',
    beats: [
      { title: 'Ki — Introduction', summary: 'Présenter les personnages et le cadre.' },
      { title: 'Shō — Développement', summary: 'Approfondir, sans bouleversement.' },
      { title: 'Ten — Retournement', summary: 'Un élément inattendu change le regard sur ce qui précède.' },
      { title: 'Ketsu — Conclusion', summary: 'Réconcilier les deux points de vue et conclure.' }
    ]
  }
]

/** Type d'élément créé par défaut à l'intérieur d'un parent. */
export function childKind(parent: StoryKind | null): StoryKind {
  if (parent === 'chapter') return 'scene'
  if (parent === null || parent === 'book' || parent === 'part' || parent === 'branch') return 'chapter'
  return 'scene'
}
