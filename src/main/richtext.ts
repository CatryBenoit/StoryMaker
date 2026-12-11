import type { RichNode } from '@shared/types'

/** Renvoie le nom à afficher pour une mention (alias choisi s'il existe encore, sinon nom actuel). */
export type NameResolver = (id: string, alias: string | null) => string

export interface FoundMention {
  targetId: string
  alias: string | null
  excerpt: string
}

const EXCERPT_RADIUS = 80

function mentionAttrs(node: RichNode): { id: string; alias: string | null } | null {
  if (node.type !== 'mention') return null
  const id = node.attrs?.id
  if (typeof id !== 'string' || !id) return null
  const label = node.attrs?.label
  return { id, alias: typeof label === 'string' && label ? label : null }
}

/** Texte brut d'un nœud, avec les mentions remplacées par les noms actuels. */
export function toPlainText(node: RichNode | null | undefined, resolve: NameResolver): string {
  if (!node) return ''
  const parts: string[] = []
  const walk = (n: RichNode): void => {
    const m = mentionAttrs(n)
    if (m) {
      parts.push(resolve(m.id, m.alias))
      return
    }
    if (n.type === 'text' && n.text) parts.push(n.text)
    if (n.type === 'hardBreak') parts.push('\n')
    n.content?.forEach(walk)
    if (isBlock(n)) parts.push('\n')
  }
  walk(node)
  return parts.join('').replace(/\n{3,}/g, '\n\n').trim()
}

function isBlock(n: RichNode): boolean {
  return n.type === 'paragraph' || n.type === 'heading' || n.type === 'blockquote' || n.type === 'codeBlock'
}

/**
 * Trouve toutes les mentions d'un document, avec un extrait du paragraphe
 * qui les contient (pour l'affichage des rétroliens).
 */
export function extractMentions(doc: RichNode | null | undefined, resolve: NameResolver): FoundMention[] {
  if (!doc) return []
  const found: FoundMention[] = []

  const visitBlock = (block: RichNode): void => {
    // On reconstruit le texte du paragraphe en notant la position de chaque mention.
    let text = ''
    const positions: { id: string; alias: string | null; start: number; end: number }[] = []
    const walkInline = (n: RichNode): void => {
      const m = mentionAttrs(n)
      if (m) {
        const label = resolve(m.id, m.alias)
        positions.push({ ...m, start: text.length, end: text.length + label.length })
        text += label
        return
      }
      if (n.type === 'text' && n.text) text += n.text
      if (n.type === 'hardBreak') text += ' '
      n.content?.forEach(walkInline)
    }
    block.content?.forEach(walkInline)
    for (const p of positions) {
      found.push({ targetId: p.id, alias: p.alias, excerpt: excerptAround(text, p.start, p.end) })
    }
  }

  const walk = (n: RichNode): void => {
    if (isBlock(n)) {
      visitBlock(n)
      return
    }
    n.content?.forEach(walk)
  }
  walk(doc)
  return found
}

function excerptAround(text: string, start: number, end: number): string {
  const from = Math.max(0, start - EXCERPT_RADIUS)
  const to = Math.min(text.length, end + EXCERPT_RADIUS)
  return (from > 0 ? '…' : '') + text.slice(from, to).trim() + (to < text.length ? '…' : '')
}
