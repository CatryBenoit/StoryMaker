import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Relation, RelationType } from '../src/shared/types'
import { BUILTIN_RELATION_TYPES } from '../src/main/builtinTypes'
import { buildFamilyTree, familyComponent } from '../src/renderer/src/familyLayout'

const types = new Map<string, RelationType>(BUILTIN_RELATION_TYPES.map((t) => [t.id, t]))
let n = 0
const rel = (typeId: string, fromId: string, toId: string): Relation => ({ id: `r${++n}`, typeId, fromId, toId, start: null, end: null, note: '' })

// Grand-parents → Aldric + Brune (couple) → Cael, Dara ; Eryn sœur de Cael sans parents connus ; Fenn = ennemi (hors famille)
const relations = [
  rel('parent', 'gp1', 'aldric'),
  rel('parent', 'gp2', 'aldric'),
  rel('spouse', 'gp1', 'gp2'),
  rel('spouse', 'aldric', 'brune'),
  rel('parent', 'aldric', 'cael'),
  rel('parent', 'brune', 'cael'),
  rel('parent', 'aldric', 'dara'),
  rel('parent', 'brune', 'dara'),
  rel('sibling', 'eryn', 'cael'),
  rel('enemy', 'fenn', 'cael')
]

test('composante familiale : ignore les relations non familiales', () => {
  const c = familyComponent('cael', relations, types)
  assert.deepEqual([...c].sort(), ['aldric', 'brune', 'cael', 'dara', 'eryn', 'gp1', 'gp2'])
})

test('arbre : générations du haut vers le bas, fratrie rattachée', () => {
  const t = buildFamilyTree('cael', relations, types, () => true)
  const y = (id: string) => t.persons.find((p) => p.id === id)!.y
  assert.ok(y('gp1') < y('aldric'), 'grand-parents au-dessus des parents')
  assert.equal(y('aldric'), y('brune'), 'le couple est sur la même ligne')
  assert.ok(y('aldric') < y('cael'))
  assert.equal(y('cael'), y('dara'))
  assert.equal(y('eryn'), y('cael'), 'la sœur est sur la génération de Cael')
  const inferred = t.edges.filter((e) => e.inferred)
  assert.equal(inferred.length, 1, 'lien déduit pour Eryn')
  assert.ok(t.edges.every((e) => e.points.length >= 2))
  assert.ok(!t.persons.some((p) => p.id === 'fenn'))
})

test('arbre : un enfant d’un parent seul, une fiche supprimée est ignorée', () => {
  const t = buildFamilyTree('x', [rel('parent', 'x', 'y'), rel('parent', 'x', 'gone')], types, (id) => id !== 'gone')
  assert.deepEqual(t.persons.map((p) => p.id).sort(), ['x', 'y'])
  assert.equal(t.unions.length, 1)
})
