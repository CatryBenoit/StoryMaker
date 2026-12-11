import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ProjectManager } from '../src/main/projects'
import {
  DEFAULT_CALENDAR,
  ageAt,
  formatDate,
  fromDay,
  moonPhase,
  normalizeCalendar,
  toDay,
  valueAt,
  weekdayOf,
  type Calendar,
  type TemporalValue
} from '../src/shared/calendar'

const cal: Calendar = normalizeCalendar({
  months: [
    { name: 'Givre', days: 30 },
    { name: 'Semailles', days: 40 },
    { name: 'Moisson', days: 30 }
  ],
  weekdays: ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven'],
  moons: [{ id: 'a', name: 'Séléna', cycle: 20, offset: 0, color: '#fff' }],
  eras: [{ id: 'e', name: 'Âge des Rois', abbr: 'AR', start: 200, color: '#f00' }],
  yearDisplay: 'absolute'
})

test('calendrier : conversion jour ↔ date, y compris années négatives', () => {
  assert.equal(toDay({ y: 1 }, cal), 100)
  assert.equal(toDay({ y: 1 }, cal, 'end'), 199)
  assert.equal(toDay({ y: 1, m: 2 }, cal), 130)
  assert.equal(toDay({ y: 1, m: 2 }, cal, 'end'), 169)
  assert.equal(toDay({ y: 1, m: 3, d: 5 }, cal), 174)
  for (const day of [-1, -150, 0, 99, 100, 174, 12345]) assert.equal(toDay(fromDay(day, cal), cal), day)
  assert.deepEqual(fromDay(-1, cal), { y: -1, m: 3, d: 30 })
  // jour hors du mois : ramené au dernier jour
  assert.equal(toDay({ y: 0, m: 1, d: 99 }, cal), 29)
})

test('calendrier : affichage, ères, jours de la semaine, lunes, âge', () => {
  assert.equal(formatDate({ y: 250, m: 2, d: 3 }, cal), '3 Semailles 250')
  assert.equal(formatDate({ y: 250, m: 2 }, cal), 'Semailles 250')
  const eraCal = { ...cal, yearDisplay: 'era' as const }
  assert.equal(formatDate({ y: 250 }, eraCal), '51 AR')
  assert.equal(formatDate({ y: 190 }, eraCal), '10 av. AR')
  assert.equal(weekdayOf(0, cal), 'Lun')
  assert.equal(weekdayOf(6, cal), 'Mar')
  assert.equal(weekdayOf(-1, cal), 'Ven')
  assert.equal(moonPhase(10, cal.moons[0]), 0.5)
  assert.equal(ageAt({ y: 250, m: 3 }, { y: 280, m: 2 }, cal), 29)
  assert.equal(ageAt({ y: 250 }, { y: 249 }, cal), null)
  assert.equal(normalizeCalendar({ months: [] }).months.length, DEFAULT_CALENDAR.months.length)
})

test('champ temporel : valeur selon la date', () => {
  const v: TemporalValue = {
    __temporal: true,
    initial: 'A',
    changes: [
      { id: '2', from: { y: 300 }, value: 'C' },
      { id: '1', from: { y: 250, m: 2 }, value: 'B' }
    ]
  }
  assert.equal(valueAt(v, { y: 240 }, cal), 'A')
  assert.equal(valueAt(v, { y: 250, m: 1 }, cal), 'A')
  assert.equal(valueAt(v, { y: 250, m: 2, d: 1 }, cal), 'B')
  assert.equal(valueAt(v, { y: 299 }, cal), 'B')
  assert.equal(valueAt(v, { y: 300 }, cal), 'C')
  assert.equal(valueAt(v, null, cal), 'C')
  assert.equal(valueAt('simple', { y: 1 }, cal), 'simple')
})

function setup() {
  const pm = new ProjectManager(mkdtempSync(join(tmpdir(), 'sm-tl-')))
  const info = pm.create('Monde', '')
  pm.open(info.id)
  const s = pm.store
  s.saveCalendar(cal)
  return s
}

test('recherche « à la date » : allégeance qui change et personnages vivants', () => {
  const s = setup()
  const x = s.createEntity('faction', 'Faction X')
  const y = s.createEntity('faction', 'Faction Y')
  const a = s.createEntity('character', 'Aldric')
  const b = s.createEntity('character', 'Brune')
  s.updateEntity(a.id, {
    fields: { birth: { y: 250 }, faction: { __temporal: true, initial: x.id, changes: [{ id: '1', from: { y: 310 }, value: y.id }] } }
  })
  s.updateEntity(b.id, { fields: { birth: { y: 240 }, death: { y: 290 }, faction: x.id } })
  const q = (year: number, faction: string) =>
    s.search({ typeIds: ['character'], at: { y: year }, aliveOnly: true, fieldFilters: [{ key: 'faction', op: 'eq', value: faction }] }).map((r) => r.entity.name)
  assert.deepEqual(q(280, x.id), ['Aldric', 'Brune'])
  assert.deepEqual(q(300, x.id), ['Aldric'])
  assert.deepEqual(q(320, x.id), [])
  assert.deepEqual(q(320, y.id), ['Aldric'])
  // les deux factions apparaissent dans les rétroliens d'Aldric
  assert.equal(s.backlinks(y.id).length, 1)
  assert.equal(s.backlinks(x.id).length, 2)
  // ancien filtre en années (recherches enregistrées en phase 1-2)
  assert.deepEqual(s.search({ aliveAt: 260 }).map((r) => r.entity.name), ['Aldric', 'Brune'])
  // comparaison de dates
  assert.deepEqual(s.search({ fieldFilters: [{ key: 'birth', op: 'lt', value: { y: 245 } }] }).map((r) => r.entity.name), ['Brune'])
})

test('pistes : fournies, personnalisées, suppression', () => {
  const s = setup()
  assert.deepEqual(s.listTracks().map((t) => t.name), ['Histoire du monde', 'Intrigue principale'])
  const t = s.saveTrack({ id: '', name: 'Guerre des Ombres', color: '#333', kind: 'custom', entityId: null, sort: 0, hidden: false })
  const e = s.createEntity('event', 'Bataille')
  s.updateEntity(e.id, { fields: { track: t.id, start: { y: 300 } } })
  assert.equal(s.timelineData().events[0].trackId, t.id)
  s.removeTrack(t.id)
  assert.equal(s.timelineData().events[0].trackId, null)
  assert.throws(() => s.removeTrack('world'))
})

test('incohérences détectées', () => {
  const s = setup()
  const a = s.createEntity('character', 'Aldric')
  const b = s.createEntity('character', 'Brune')
  const c = s.createEntity('character', 'Cael')
  const city = s.createEntity('place', 'Valombre')
  const fort = s.createEntity('place', 'Fort-Noir')
  const keep = s.createEntity('place', 'Donjon de Valombre')
  s.updateEntity(keep.id, { fields: { parent: city.id } })
  s.updateEntity(a.id, { fields: { birth: { y: 250 }, death: { y: 300 } } })
  s.updateEntity(b.id, { fields: { birth: { y: 280 }, death: { y: 270 } } })
  s.updateEntity(c.id, { fields: { birth: { y: 240 } } })
  const war = s.createEntity('event', 'Guerre')
  s.updateEntity(war.id, { fields: { start: { y: 310 }, end: { y: 315 } } })
  const battle = s.createEntity('event', 'Bataille du Gué')
  s.updateEntity(battle.id, { fields: { start: { y: 320, m: 1 }, parent: war.id, location: fort.id, participants: [a.id, c.id] } })
  const council = s.createEntity('event', 'Conseil')
  s.updateEntity(council.id, { fields: { start: { y: 320, m: 1, d: 10 }, location: city.id, participants: [c.id] } })
  const feast = s.createEntity('event', 'Festin')
  s.updateEntity(feast.id, { fields: { start: { y: 320, m: 1, d: 12 }, location: keep.id, participants: [c.id] } })
  s.saveRelation({ id: '', typeId: 'parent', fromId: c.id, toId: a.id, start: null, end: null, note: '' })
  s.saveRelation({ id: '', typeId: 'ally', fromId: a.id, toId: c.id, start: 230, end: null, note: '' })

  const ids = s.issues().map((i) => i.id.split(':')[0]).sort()
  assert.deepEqual(ids, ['dead', 'life', 'nest', 'rel-birth', 'rel-birth', 'twice', 'twice'].sort())
  const twice = s.issues().filter((i) => i.id.startsWith('twice'))
  // Conseil (Valombre) et Festin (Donjon, qui est DANS Valombre) ne sont pas en conflit entre eux.
  assert.ok(twice.every((i) => i.entityIds.includes(battle.id)))

  // L'ordre parent / enfant : Cael (240) parent d'Aldric (250) est cohérent ; l'inverse non.
  s.saveRelation({ id: '', typeId: 'parent', fromId: a.id, toId: c.id, start: null, end: null, note: '' })
  assert.ok(s.issues().some((i) => i.id.startsWith('parent-age')))
})
