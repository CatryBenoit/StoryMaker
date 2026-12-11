import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, existsSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import AdmZip from 'adm-zip'
import { ProjectManager } from '../src/main/projects'
import type { RichNode } from '../src/shared/types'

const doc = (...inline: RichNode[]): RichNode => ({ type: 'doc', content: [{ type: 'paragraph', content: inline }] })
const text = (t: string): RichNode => ({ type: 'text', text: t })
const mention = (id: string, label: string | null = null): RichNode => ({ type: 'mention', attrs: { id, label } })

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'sm-test-'))
  const pm = new ProjectManager(root)
  const info = pm.create('Mon monde', 'desc')
  pm.open(info.id)
  return { root, pm, info, s: pm.store }
}

test('types fournis présents et fiche libre convertible', () => {
  const { s } = setup()
  assert.equal(s.listTypes().filter((t) => t.builtin).length, 9)
  const intel = s.createEntity(null, 'Intel')
  assert.equal(intel.typeId, null)
  const converted = s.updateEntity(intel.id, { typeId: 'faction' })
  assert.equal(converted.id, intel.id)
  assert.equal(converted.typeId, 'faction')
})

test('renommage : les mentions affichent le nouveau nom, rétroliens et recherche suivent', () => {
  const { s } = setup()
  const axel = s.createEntity('character', 'Axel')
  const village = s.createEntity('place', 'Bourg-Gris')
  s.updateEntity(village.id, { content: doc(text('Le forgeron '), mention(axel.id), text(' vit ici.')) })

  let bl = s.backlinks(axel.id)
  assert.equal(bl.length, 1)
  assert.equal(bl[0].sourceId, village.id)
  assert.match(bl[0].excerpt, /Le forgeron Axel vit ici/)
  assert.equal(s.search({ text: 'axel' }).map((r) => r.entity.id).sort().join(), [axel.id, village.id].sort().join())

  s.updateEntity(axel.id, { name: 'Jojo' })
  bl = s.backlinks(axel.id)
  assert.match(bl[0].excerpt, /Le forgeron Jojo vit ici/)
  assert.deepEqual(s.search({ text: 'jojo' }).map((r) => r.entity.id).sort(), [axel.id, village.id].sort())
  assert.deepEqual(s.search({ text: 'axel' }).map((r) => r.entity.id), [])
})

test('alias : affiché tant qu’il existe, sinon retour au nom', () => {
  const { s } = setup()
  const a = s.createEntity('character', 'Aldric')
  s.updateEntity(a.id, { aliases: ['Le Roi Gris'] })
  assert.equal(s.resolveName(a.id, 'Le Roi Gris'), 'Le Roi Gris')
  s.updateEntity(a.id, { aliases: [] })
  assert.equal(s.resolveName(a.id, 'Le Roi Gris'), 'Aldric')
  assert.equal(s.resolveName('inexistant', null), '(lien cassé)')
  assert.equal(s.search({ text: 'aldr' }).length, 1)
})

test('champs liens = rétroliens, filtres par champ, type et tag', () => {
  const { s } = setup()
  const f = s.createEntity('faction', 'Ordre du Lys')
  const a = s.createEntity('character', 'Aldric')
  const b = s.createEntity('character', 'Brune')
  s.updateEntity(a.id, { fields: { faction: f.id, status: 'Vivant', birth: 250 } })
  s.updateEntity(b.id, { fields: { faction: f.id, status: 'Mort', birth: 310 } })
  const bl = s.backlinks(f.id)
  assert.equal(bl.length, 2)
  assert.ok(bl.every((x) => x.via === 'field'))

  const res = s.search({ typeIds: ['character'], fieldFilters: [{ key: 'faction', op: 'eq', value: f.id }, { key: 'status', op: 'eq', value: 'vivant' }] })
  assert.deepEqual(res.map((r) => r.entity.name), ['Aldric'])
  assert.deepEqual(s.search({ fieldFilters: [{ key: 'birth', op: 'gt', value: 300 }] }).map((r) => r.entity.name), ['Brune'])

  s.updateEntity(b.id, { fields: { faction: f.id, status: 'Mort', birth: 310, death: 360 } })
  assert.deepEqual(s.search({ typeIds: ['character'], fieldFilters: [{ key: 'faction', op: 'eq', value: f.id }], aliveAt: 300 }).map((r) => r.entity.name), ['Aldric'])
  assert.deepEqual(s.search({ aliveAt: 320 }).map((r) => r.entity.name), ['Aldric', 'Brune'])
  assert.deepEqual(s.search({ aliveAt: 400 }).map((r) => r.entity.name), ['Aldric'])
  assert.deepEqual(
    s.lifespans().sort((x, y) => (x.birth?.y ?? 0) - (y.birth?.y ?? 0)).map((l) => [l.birth, l.death]),
    [[{ y: 250 }, null], [{ y: 310 }, { y: 360 }]]
  )

  const tag = s.saveTag({ id: '', name: 'Héros', color: '#f00' })
  s.setEntityTags(b.id, [tag.id])
  assert.deepEqual(s.search({ tagIds: [tag.id] }).map((r) => r.entity.name), ['Brune'])
  assert.deepEqual(s.search({ typeIds: ['__free__'] }), [])
})

test('type personnalisé supprimé : ses fiches deviennent libres', () => {
  const { s } = setup()
  const t = s.saveType({ id: '', name: 'Vaisseau', icon: '🚀', color: '#123456', builtin: false, sort: 0, fields: [{ key: 'crew', label: 'Équipage', kind: 'number' }] })
  const e = s.createEntity(t.id, 'Le Faucon')
  s.removeType(t.id)
  assert.equal(s.getEntity(e.id)!.typeId, null)
  assert.throws(() => s.removeType('character'))
})

test('images : portrait unique, galerie, suppression des fichiers', () => {
  const { s, root } = setup()
  const img = join(root, 'pic.png')
  writeFileSync(img, Buffer.from([0x89, 0x50, 0x4e, 0x47]))
  const e = s.createEntity('character', 'Aldric')
  s.addAssets(e.id, 'portrait', [img])
  s.addAssets(e.id, 'portrait', [img])
  s.addAssets(e.id, 'gallery', [img, img, join(root, 'nope.txt')])
  const got = s.getEntity(e.id)!
  assert.ok(got.portrait)
  assert.equal(got.gallery.length, 2)
  assert.equal(readdirSync(s.assetsDir).length, 3)
  s.removeEntity(e.id)
  assert.equal(readdirSync(s.assetsDir).length, 0)
})

test('export puis import (nouvel ordinateur, conflit, copie, remplacement)', async () => {
  const { pm, info, s, root } = setup()
  const img = join(root, 'pic.png')
  writeFileSync(img, Buffer.from([1, 2, 3]))
  const a = s.createEntity('character', 'Aldric')
  s.addAssets(a.id, 'gallery', [img])
  const file = join(root, 'monde.storymaker')
  pm.exportTo(info.id, file) // projet ouvert : doit fonctionner quand même

  // Autre ordinateur
  const other = new ProjectManager(mkdtempSync(join(tmpdir(), 'sm-other-')))
  const r1 = other.importFrom(file)
  assert.equal(r1.status, 'ok')
  other.open(info.id)
  const imported = other.store.getEntity(a.id)!
  assert.equal(imported.name, 'Aldric')
  assert.ok(existsSync(join(other.store.assetsDir, imported.gallery[0].file)))
  other.close()

  // Même ordinateur : conflit
  const r2 = pm.importFrom(file)
  assert.equal(r2.status, 'conflict')
  const copy = await pm.resolveImport(file, 'copy')
  assert.equal(copy.status, 'ok')
  assert.notEqual(copy.status === 'ok' && copy.project.id, info.id)
  assert.equal(pm.list().length, 2)

  pm.store.updateEntity(a.id, { name: 'Modifié' })
  const rep = await pm.resolveImport(file, 'replace')
  assert.equal(rep.status, 'ok')
  pm.open(info.id)
  assert.equal(pm.store.getEntity(a.id)!.name, 'Aldric')
  assert.equal(pm.list().length, 2)
})

test('archive malveillante ou invalide refusée', () => {
  const { pm, root } = setup()
  const bad = join(root, 'bad.storymaker')
  writeFileSync(bad, 'pas un zip')
  assert.throws(() => pm.importFrom(bad), /valide/)
  const zip = new AdmZip()
  zip.addFile('manifest.json', Buffer.from(JSON.stringify({ format: 1, projectId: '../../etc' })))
  zip.addFile('project.db', Buffer.from('x'))
  zip.writeZip(bad)
  assert.throws(() => pm.importFrom(bad), /invalide/)
})

test('duplication du projet', () => {
  const { pm, info, s } = setup()
  s.createEntity('place', 'Valombre')
  const dup = pm.duplicate(info.id)
  assert.equal(dup.entityCount, 1)
  assert.match(dup.name, /copie/)
})

test('relations : types fournis, sens, doublons, suppression en cascade', () => {
  const { s } = setup()
  const types = s.listRelationTypes()
  assert.equal(types.length, 8)
  assert.equal(types.find((t) => t.id === 'parent')!.inverseLabel, 'Enfant de')
  const a = s.createEntity('character', 'Aldric')
  const b = s.createEntity('character', 'Brune')
  const c = s.createEntity('character', 'Cael')
  s.saveRelation({ id: '', typeId: 'parent', fromId: a.id, toId: c.id, start: null, end: null, note: '' })
  s.saveRelation({ id: '', typeId: 'spouse', fromId: a.id, toId: b.id, start: 240, end: null, note: 'Mariage politique' })
  // symétrique : le doublon dans l'autre sens est refusé
  assert.throws(() => s.saveRelation({ id: '', typeId: 'spouse', fromId: b.id, toId: a.id, start: null, end: null, note: '' }), /existe déjà/)
  // orientée : l'autre sens est une autre relation
  s.saveRelation({ id: '', typeId: 'parent', fromId: c.id, toId: a.id, start: null, end: null, note: '' })
  assert.throws(() => s.saveRelation({ id: '', typeId: 'ally', fromId: a.id, toId: a.id, start: null, end: null, note: '' }), /elle-même/)
  assert.equal(s.listRelations(a.id).length, 3)
  assert.equal(s.listRelations(b.id)[0].start, 240)

  // type personnalisé, puis suppression : ses relations disparaissent
  const debt = s.saveRelationType({ id: '', label: 'Doit une dette à', inverseLabel: 'Créancier de', color: '#123456', family: null, builtin: false, sort: 0 })
  s.saveRelation({ id: '', typeId: debt.id, fromId: b.id, toId: c.id, start: null, end: null, note: '' })
  assert.equal(s.listRelations().length, 4)
  s.removeRelationType(debt.id)
  assert.equal(s.listRelations().length, 3)
  assert.throws(() => s.removeRelationType('parent'))
  // le rôle familial d'un type fourni ne peut pas être changé
  const p = s.saveRelationType({ ...types[0], label: 'Père/Mère de', family: null })
  assert.equal(p.family, 'parent')
  assert.equal(p.label, 'Père/Mère de')

  // supprimer une fiche supprime ses relations
  s.removeEntity(a.id)
  assert.equal(s.listRelations().length, 0)
})

test('migration : un projet au schéma 1 passe au dernier schéma', () => {
  const root = mkdtempSync(join(tmpdir(), 'sm-mig-'))
  const pm = new ProjectManager(root)
  const info = pm.create('Ancien', '')
  // On simule une base créée par la version 1 : on retire ce que la v2 a ajouté.
  pm.open(info.id)
  const db = pm.store.db
  db.exec('DROP TABLE relations; DROP TABLE relation_types; DROP TABLE tracks; DROP TABLE knowledge; DROP TABLE thread_beats; DROP TABLE threads; DROP TABLE secrets; DROP TABLE story_nodes; DROP TABLE story_fts;')
  // Ancien format : les dates étaient de simples années.
  const old = pm.store.createEntity('character', 'Ancien')
  db.prepare('UPDATE entities SET fields = ? WHERE id = ?').run(JSON.stringify({ birth: 120, death: 180, status: 'Mort' }), old.id)
  const row = db.prepare("SELECT fields FROM entity_types WHERE id = 'character'").get() as { fields: string }
  db.prepare("UPDATE entity_types SET fields = ? WHERE id = 'character'").run(JSON.stringify(JSON.parse(row.fields).filter((f: { key: string }) => f.key !== 'arcSteps')))
  db.pragma('user_version = 1')
  pm.close()
  pm.open(info.id)
  assert.equal(pm.store.db.pragma('user_version', { simple: true }), 4)
  assert.deepEqual(pm.store.story.tree(), [])
  assert.deepEqual(pm.store.getEntity(old.id)!.fields, { birth: { y: 120 }, death: { y: 180 }, status: 'Mort' })
  assert.deepEqual(pm.store.listTracks().map((t) => t.id), ['world', 'story'])
  assert.ok(pm.store.getType('event')!.fields.some((f) => f.key === 'track'))
  assert.ok(pm.store.getType('character')!.fields.find((f) => f.key === 'faction')!.temporal)
  assert.equal(pm.store.listRelationTypes().length, 8)
  assert.ok(pm.store.getType('character')!.fields.some((f) => f.key === 'arcSteps'))
})

test('étapes clés indexées pour la recherche', () => {
  const { s } = setup()
  const a = s.createEntity('character', 'Aldric')
  s.updateEntity(a.id, { fields: { arcSteps: [{ id: '1', title: 'Trahison du frère', when: 'Tome 1', note: '' }] } })
  assert.deepEqual(s.search({ text: 'trahison' }).map((r) => r.entity.name), ['Aldric'])
})
