import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ProjectManager } from '../src/main/projects'
import { EMPTY_LANGUAGE, GENERATORS, NAME_CULTURES, applyAffix, generate, generateWord, makeRand, normalizeLanguage } from '../src/shared/generators'
import { DEFAULT_QUESTIONS, questionsFor } from '../src/shared/questionnaires'

test('langue : les mots respectent la phonologie', () => {
  const lang = normalizeLanguage({ consonants: ['k', 'th'], vowels: ['a', 'o'], patterns: ['cv', 'CVC'], minSyllables: 2, maxSyllables: 2, forbidden: ['kk'] })
  const rand = makeRand(42)
  for (let i = 0; i < 200; i++) {
    const w = generateWord(lang, rand)
    assert.match(w, /^((k|th)(a|o)(k|th)?){2}$/, w)
    assert.ok(!w.includes('kk'), w)
  }
  // Même graine, mêmes mots.
  assert.equal(generateWord(lang, makeRand(7)), generateWord(lang, makeRand(7)))
  assert.deepEqual(normalizeLanguage(null).vowels, EMPTY_LANGUAGE.vowels)
})

test('affixes', () => {
  assert.equal(applyAffix('karo', { form: '-th', kind: 'suffix' }), 'karoth')
  assert.equal(applyAffix('karo', { form: 'ol', kind: 'suffix' }), 'karol')
  assert.equal(applyAffix('karo', { form: 'o-', kind: 'suffix' }), 'karo')
  assert.equal(applyAffix('karo', { form: 'an-', kind: 'prefix' }), 'ankaro')
  assert.equal(applyAffix('naro', { form: 'en', kind: 'prefix' }), 'enaro')
})

test('générateurs : tous produisent une fiche utilisable', () => {
  const rand = makeRand(1)
  const ctx = { characters: [{ id: 'c1', name: 'Axel' }, { id: 'c2', name: 'Mira' }], places: [{ id: 'p1', name: 'Port-Sel' }], factions: [{ id: 'f1', name: 'La Guilde' }] }
  for (const culture of NAME_CULTURES) {
    for (const g of GENERATORS) {
      for (let i = 0; i < 20; i++) {
        const r = generate(g.id, culture.language, rand, ctx)
        assert.ok(r.title.trim().length > 1, `${g.id} ${culture.id}`)
        assert.ok(r.summary.length > 1)
        assert.ok(!/undefined|NaN|\?/.test(r.summary), r.summary)
      }
    }
  }
  // Les rumeurs citent les fiches du projet avec des mentions.
  let mentioned = false
  for (let i = 0; i < 30; i++) {
    const r = generate('rumor', NAME_CULTURES[0].language, rand, ctx)
    const json = JSON.stringify(r.content)
    if (json.includes('"mention"')) mentioned = true
  }
  assert.ok(mentioned)
  const town = generate('town', NAME_CULTURES[1].language, makeRand(3), ctx)
  assert.equal(town.typeId, 'place')
  assert.ok(typeof town.fields.population === 'number')
})

test('questionnaires : listes personnalisées, réponses cherchables', () => {
  const pm = new ProjectManager(mkdtempSync(join(tmpdir(), 'sm-tools-')))
  pm.open(pm.create('Monde', '').id)
  const s = pm.store
  assert.ok(s.getType('system'))
  assert.equal(questionsFor('religion', s.customQuestions())[0].text, DEFAULT_QUESTIONS.religion[0].text)
  s.saveQuestions('religion', [{ id: '', text: 'Qui sont les prêtres ?' }, { id: 'x', text: '  ' }])
  const custom = questionsFor('religion', s.customQuestions())
  assert.equal(custom.length, 1)
  assert.ok(custom[0].id)
  s.saveQuestions('religion', null)
  assert.equal(questionsFor('religion', s.customQuestions()).length, DEFAULT_QUESTIONS.religion.length)

  const r = s.createEntity('religion', 'Culte des Marées')
  s.updateEntity(r.id, { fields: { _answers: { 'religion-1': 'Les morts sont confiés à la mer sur des radeaux de sel.' } } })
  assert.equal(s.search({ text: 'radeaux' })[0]?.entity.id, r.id)
  const l = s.createEntity('language', 'Vieux-sylvain')
  s.updateEntity(l.id, { fields: { _language: { ...EMPTY_LANGUAGE, lexicon: [{ id: '1', word: 'aelith', meaning: 'étoile du soir', pos: 'nom', note: '' }] } } })
  assert.equal(s.search({ text: 'aelith' })[0]?.entity.id, l.id)
  assert.equal(s.search({ text: 'étoile' })[0]?.entity.id, l.id)
})

test('rumeurs : élision devant une voyelle', () => {
  const ctx = { characters: [{ id: 'c1', name: 'Axel' }, { id: 'c2', name: 'Ilse' }], places: [{ id: 'p1', name: 'Ombreval' }], factions: [{ id: 'f1', name: 'Ordre du Lys' }] }
  const rand = makeRand(5)
  for (let i = 0; i < 60; i++) {
    const r = generate('rumor', NAME_CULTURES[0].language, rand, ctx)
    assert.ok(!/\b(que|de) [AEIOU]/.test(r.summary), r.summary)
  }
  for (let i = 0; i < 300; i++) assert.ok(!/[aeiouy]{3}/.test(generateWord(NAME_CULTURES[0].language, rand).toLowerCase()))
})
