import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ProjectManager } from '../src/main/projects'
import { countWords, knownAt, pathTo, readingOrder, storyFlow } from '../src/shared/story'
import type { RichNode } from '../src/shared/types'

function setup() {
  const pm = new ProjectManager(mkdtempSync(join(tmpdir(), 'sm-story-')))
  const info = pm.create('Roman', '')
  pm.open(info.id)
  return pm.store
}

const doc = (...parts: (string | { id: string })[]): RichNode => ({
  type: 'doc',
  content: [
    {
      type: 'paragraph',
      content: parts.map((p) => (typeof p === 'string' ? { type: 'text', text: p } : { type: 'mention', attrs: { id: p.id, label: null } }))
    }
  ]
})

test('arborescence : création, ordre, déplacement, suppression', () => {
  const s = setup()
  const book = s.story.create(null, 'book', 'Tome 1')
  const c1 = s.story.create(book.id, 'chapter', 'Chapitre 1')
  const c3 = s.story.create(book.id, 'chapter', 'Chapitre 3')
  const c2 = s.story.create(book.id, 'chapter', 'Chapitre 2', c1.id)
  const titles = () => s.story.tree().filter((n) => n.parentId === book.id).sort((a, b) => a.sort - b.sort).map((n) => n.title)
  assert.deepEqual(titles(), ['Chapitre 1', 'Chapitre 2', 'Chapitre 3'])
  s.story.move(c3.id, book.id, 0)
  assert.deepEqual(titles(), ['Chapitre 3', 'Chapitre 1', 'Chapitre 2'])
  const sc = s.story.create(c1.id, 'scene', 'Scène')
  assert.throws(() => s.story.create(sc.id, 'scene', 'Impossible'))
  assert.throws(() => s.story.move(book.id, c1.id, 0))
  s.story.remove(c1.id)
  assert.equal(s.story.get(sc.id), null)
  assert.deepEqual(titles(), ['Chapitre 3', 'Chapitre 2'])
  assert.ok(c2)
})

test('scène : texte, mots, mentions, rétroliens et renommage', () => {
  const s = setup()
  const axel = s.createEntity('character', 'Axel')
  const port = s.createEntity('place', 'Port-Sel')
  const sc = s.story.create(null, 'scene', 'Arrivée')
  const full = s.story.update(sc.id, { content: doc('Ce matin-là, ', { id: axel.id }, " entra dans l'auberge."), locationId: port.id, present: [axel.id] })
  assert.equal(full.words, countWords('Ce matin-là, Axel entra dans l’auberge.'))
  assert.equal(full.words, 6)
  assert.deepEqual(full.mentions, [axel.id])
  const links = s.backlinks(axel.id)
  assert.ok(links.some((l) => l.sourceKind === 'story' && l.sourceId === sc.id && l.via === 'text' && /Axel entra/.test(l.excerpt)))
  assert.ok(s.backlinks(port.id).some((l) => l.sourceKind === 'story' && l.excerpt === 'Lieu de la scène'))
  // Renommage : la recherche dans le manuscrit trouve le nouveau nom.
  s.updateEntity(axel.id, { name: 'Jojo' })
  assert.equal(s.story.search('jojo')[0]?.node.id, sc.id)
  assert.ok(s.backlinks(axel.id).find((l) => l.sourceKind === 'story' && l.via === 'text')!.excerpt.includes('Jojo entra'))
  // Supprimer la fiche la retire des personnages présents.
  s.removeEntity(axel.id)
  assert.deepEqual(s.story.get(sc.id)!.present, [])
})

test('embranchement : la suite passe dans la première branche', () => {
  const s = setup()
  const c1 = s.story.create(null, 'chapter', 'Ch. 1')
  const c2 = s.story.create(null, 'chapter', 'Ch. 2')
  const c3 = s.story.create(null, 'chapter', 'Ch. 3')
  const [a, b] = s.story.branch(c1.id, ['Axel survit', 'Axel meurt'])
  const tree = s.story.tree()
  assert.deepEqual(
    tree.filter((n) => n.parentId === null).sort((x, y) => x.sort - y.sort).map((n) => n.title),
    ['Ch. 1', 'Axel survit', 'Axel meurt']
  )
  assert.deepEqual(tree.filter((n) => n.parentId === a.id).map((n) => n.id).sort(), [c2.id, c3.id].sort())
  const c2b = s.story.create(b.id, 'chapter', 'Ch. 2 bis')
  const sb = s.story.create(c2b.id, 'scene', 'La veillée')
  const sa = s.story.create(c2.id, 'scene', 'Le réveil')
  const order = readingOrder(s.story.tree())
  // Une scène d'une branche ne voit pas l'autre branche.
  const path = pathTo(order, sb.id).map((e) => e.node.title)
  assert.ok(path.includes('Ch. 1') && path.includes('Axel meurt') && !path.includes('Le réveil') && !path.includes('Ch. 2'))
  assert.ok(pathTo(order, sa.id).every((e) => e.node.id !== sb.id))
  // Graphe de l'histoire : Ch.1 → deux branches.
  const flow = storyFlow(s.story.tree())
  assert.ok(flow.edges.some(([f, t]) => f === c1.id && t === a.id))
  assert.ok(flow.edges.some(([f, t]) => f === c1.id && t === b.id))
  assert.ok(flow.edges.some(([f, t]) => f === a.id && t === c2.id))
  assert.ok(flow.edges.some(([f, t]) => f === c2.id && t === c3.id))
  // Reprendre une scène d'une branche dans l'autre.
  const copy = s.story.copy(sa.id, c2b.id)
  assert.equal(copy.parentId, c2b.id)
  assert.equal(copy.title, 'Le réveil')
  // Copier un chapitre dans lui-même ne boucle pas.
  const self = s.story.copy(c2.id, c2.id)
  assert.equal(s.story.tree().filter((n) => n.parentId === self.id).length, 1)
})

test('modèles de structure', () => {
  const s = setup()
  const book = s.story.create(null, 'book', 'Tome')
  const made = s.story.applyTemplate(book.id, 'hero-journey')
  assert.equal(made.length, 12)
  assert.ok(made.every((n) => n.kind === 'chapter' && n.summary))
  const scenes = s.story.applyTemplate(made[0].id, 'kishotenketsu')
  assert.deepEqual(scenes.map((n) => n.kind), ['scene', 'scene', 'scene', 'scene'])
})

test('fils narratifs, secrets et alertes', () => {
  const s = setup()
  const axel = s.createEntity('character', 'Axel')
  const mira = s.createEntity('character', 'Mira')
  s.updateEntity(mira.id, { fields: { birth: { y: 300 }, death: { y: 340 } } })
  const s1 = s.story.create(null, 'scene', 'Le couteau')
  const s2 = s.story.create(null, 'scene', 'Le procès')
  const s3 = s.story.create(null, 'scene', 'Les aveux')
  const t = s.story.saveThread({ id: '', name: 'Le couteau rouillé', kind: 'clue', color: '#f00', description: '', sort: 0 })
  const setupBeat = s.story.saveBeat({ id: '', threadId: t.id, sceneId: s1.id, kind: 'setup', note: '' })
  let issues = s.issues()
  assert.ok(issues.some((i) => i.id === `setup:${setupBeat.id}`))
  // Un payoff AVANT la mise en place ne compte pas.
  const early = s.story.saveBeat({ id: '', threadId: t.id, sceneId: s1.id, kind: 'payoff', note: '' })
  s.story.removeBeat(early.id)
  s.story.saveBeat({ id: '', threadId: t.id, sceneId: s3.id, kind: 'payoff', note: '' })
  issues = s.issues()
  assert.ok(!issues.some((i) => i.id.startsWith('setup:')))

  const secret = s.story.saveSecret({ id: '', title: 'Mira est la reine', description: '', sort: 0 })
  const use = s.story.saveKnowledge({ id: '', secretId: secret.id, entityId: axel.id, sceneId: s2.id, kind: 'uses', note: '' })
  assert.ok(s.issues().some((i) => i.id === `secret:${use.id}`))
  s.story.saveKnowledge({ id: '', secretId: secret.id, entityId: axel.id, sceneId: s1.id, kind: 'learns', note: '' })
  assert.ok(!s.issues().some((i) => i.id.startsWith('secret:')))
  const order = readingOrder(s.story.tree())
  assert.deepEqual([...knownAt(order, s.story.knowledge(), axel.id, s3.id).keys()], [secret.id])
  assert.equal(knownAt(order, s.story.knowledge(), mira.id, s3.id).size, 0)

  // Personnage présent dans une scène datée après sa mort.
  s.story.update(s3.id, { storyDate: { y: 350 }, present: [mira.id] })
  const dead = s.issues().find((i) => i.id === `scene-dead:${s3.id}:${mira.id}`)
  assert.ok(dead)
  assert.deepEqual(dead!.storyIds, [s3.id])
  assert.equal(s.timelineData().scenes.length, 1)
})
