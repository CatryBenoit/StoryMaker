import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_CALENDAR, yearLength } from '../src/shared/calendar'
import { COLLAPSED_W, makeScale, makeTicks, precisionFor } from '../src/renderer/src/timelineScale'

const Y = yearLength(DEFAULT_CALENDAR)

test('échelle linéaire et inverse', () => {
  const s = makeScale(0.5, [])
  assert.equal(s.X(100), 50)
  assert.ok(Math.abs(s.inv(50) - 100) < 1e-6)
  assert.ok(Math.abs(s.inv(-25) + 50) < 1e-6)
})

test('une ère repliée occupe une largeur fixe', () => {
  const seg = { a: 0, b: 200 * Y }
  const s = makeScale(0.1, [seg])
  assert.ok(Math.abs(s.X(seg.b) - s.X(seg.a) - COLLAPSED_W) < 1e-6)
  // Après l'ère repliée, l'échelle reprend normalement.
  assert.ok(Math.abs(s.X(seg.b + 1000) - s.X(seg.b) - 100) < 1e-6)
  // Avant aussi.
  assert.ok(Math.abs(s.X(-1000) + 100) < 1e-6)
  const mid = s.X(seg.b + 500)
  assert.ok(Math.abs(s.inv(mid) - (seg.b + 500)) < 1e-3)
})

test('graduations et précision selon le zoom', () => {
  const far = makeScale(1000 / (1000 * Y), [])
  assert.equal(precisionFor(far, DEFAULT_CALENDAR), 'year')
  const ticks = makeTicks(far, 0, 1000, DEFAULT_CALENDAR)
  assert.ok(ticks.length >= 5 && ticks.length <= 20, `${ticks.length} graduations`)
  assert.ok(ticks.some((t) => t.label === '0' && Math.abs(t.x) < 1e-6))

  const month = makeScale(1000 / Y, [])
  assert.equal(precisionFor(month, DEFAULT_CALENDAR), 'month')
  const mt = makeTicks(month, 0, 1000, DEFAULT_CALENDAR)
  assert.ok(mt.some((t) => t.label === 'Février'), mt.map((t) => t.label).join(','))

  const day = makeScale(40, [])
  assert.equal(precisionFor(day, DEFAULT_CALENDAR), 'day')
  const dt = makeTicks(day, 0, 400, DEFAULT_CALENDAR)
  const first = dt.find((t) => Math.abs(t.x) < 1e-6)
  assert.equal(first?.major, true)
  assert.ok(first?.label.startsWith('Janvier'))
  assert.ok(dt.filter((t) => t.x >= 0 && t.x <= 400).length === 11)
})

test('les graduations sautent les ères repliées', () => {
  const s = makeScale(1000 / (500 * Y), [{ a: 0, b: 300 * Y }])
  const ticks = makeTicks(s, s.X(-10 * Y), s.X(500 * Y), DEFAULT_CALENDAR)
  const years = ticks.map((t) => t.label)
  assert.ok(!years.some((l) => ['50', '100', '150', '200', '250'].includes(l)), years.join(','))
  assert.ok(years.includes('300') || years.includes('350'), years.join(','))
})
