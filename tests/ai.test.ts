import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer, type IncomingHttpHeaders } from 'node:http'
import type { AddressInfo } from 'node:net'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ProjectManager } from '../src/main/projects'
import { AiService, type KeyVault } from '../src/main/ai'
import { LoreContext, keywords } from '../src/main/aiContext'
import type { RichNode } from '../src/shared/types'

// Faux serveur de l'API Messages : répond en flux SSE avec le texte demandé.
interface Captured {
  body: Record<string, unknown>
  headers: IncomingHttpHeaders
}
type Reply = { text: string } | { status: number; error: string }

async function mockApi(reply: (body: Record<string, unknown>) => Reply) {
  const calls: Captured[] = []
  const server = createServer((req, res) => {
    let raw = ''
    req.on('data', (c) => (raw += c))
    req.on('end', () => {
      const body = JSON.parse(raw) as Record<string, unknown>
      calls.push({ body, headers: req.headers })
      const r = reply(body)
      if ('status' in r) {
        res.writeHead(r.status, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: r.error } }))
        return
      }
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      const send = (type: string, data: object) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`)
      send('message_start', {
        message: { id: 'msg_test', type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 0 } }
      })
      send('content_block_start', { index: 0, content_block: { type: 'text', text: '' } })
      // Le texte arrive en deux morceaux, comme une vraie réponse.
      const half = Math.ceil(r.text.length / 2)
      for (const part of [r.text.slice(0, half), r.text.slice(half)]) send('content_block_delta', { index: 0, delta: { type: 'text_delta', text: part } })
      send('content_block_stop', { index: 0 })
      send('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 5 } })
      send('message_stop', {})
      res.end()
    })
  })
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  return { url, calls, close: () => new Promise<void>((ok) => server.close(() => ok())) }
}

// Chiffrement factice : réversible, mais la clé n'apparaît pas en clair.
const vault: KeyVault = {
  secure: () => false,
  encrypt: (s) => `t:${[...s].reverse().join('')}`,
  decrypt: (s) => [...s.slice(2)].reverse().join('')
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

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'sm-ai-'))
  const pm = new ProjectManager(join(dir, 'projects'))
  pm.open(pm.create('Monde', '').id)
  return { store: pm.store, settings: join(dir, 'ai-settings.json') }
}

const userText = (body: Record<string, unknown>): string => {
  const msgs = body.messages as { role: string; content: string }[]
  return msgs[msgs.length - 1].content
}

test('réglages : désactivé par défaut, clé chiffrée, effacement', async () => {
  const { store, settings } = setup()
  const ai = new AiService(settings, vault, { baseURL: 'http://127.0.0.1:9' })
  assert.equal(ai.status().enabled, false)
  const res = await ai.ask(store, 'Qui ?', [])
  assert.equal(res.ok, false)
  assert.match(!res.ok ? res.error : '', /désactivé/)

  const st = ai.configure({ enabled: true, apiKey: 'sk-ant-secret-1234' })
  assert.equal(st.hasSavedKey, true)
  assert.equal(st.keyHint, '…1234')
  assert.ok(!readFileSync(settings, 'utf8').includes('sk-ant-secret'))
  // Les réglages sont relus au démarrage suivant.
  const again = new AiService(settings, vault)
  assert.equal(again.status().enabled, true)
  assert.equal(again.status().keyHint, '…1234')
  assert.equal(again.configure({ apiKey: null }).hasSavedKey, false)
})

test('assistant : contexte du lore, citations, flux de texte', async () => {
  const { store, settings } = setup()
  const aldric = store.createEntity('character', 'Aldric')
  const jojo = store.createEntity('character', 'Jojo')
  store.updateEntity(aldric.id, { content: doc('Roi déchu, frère de ', { id: jojo.id }, '.') })
  const parent = store.listRelationTypes()[0]
  store.saveRelation({ id: '', typeId: parent.id, fromId: aldric.id, toId: jojo.id, start: null, end: null, note: '' })
  const scene = store.story.create(null, 'scene', 'Le couronnement')
  store.story.update(scene.id, { content: doc('Aldric reçoit la couronne volée.') })

  const api = await mockApi(() => ({ text: `Aldric [[${aldric.id}]] est un roi déchu.` }))
  const deltas: string[] = []
  const ai = new AiService(settings, vault, { baseURL: api.url, onDelta: (_id, t) => deltas.push(t) })
  ai.configure({ enabled: true, apiKey: 'sk-test' })
  const res = await ai.ask(store, 'Qui est aldric ?', [], 'r1')
  await api.close()

  assert.ok(res.ok, !res.ok ? res.error : '')
  assert.equal(res.value.text, `Aldric [[${aldric.id}]] est un roi déchu.`)
  assert.deepEqual(res.value.entityIds.sort(), [aldric.id, jojo.id].sort())
  assert.deepEqual(res.value.storyIds, [scene.id])
  assert.equal(deltas.join(''), res.value.text)
  assert.ok(deltas.length >= 2)

  const { body, headers } = api.calls[0]
  assert.equal(body.model, 'claude-opus-5-5')
  assert.equal(body.stream, true)
  assert.deepEqual(body.thinking, { type: 'adaptive' })
  assert.deepEqual(body.output_config, { effort: 'medium' })
  assert.equal(body.fallbacks, 'default')
  assert.match(String(headers['anthropic-beta']), /server-side-fallback-2026-07-01/)
  assert.equal(headers.authorization, 'Bearer sk-test')
  const sent = userText(body)
  assert.ok(sent.includes(`### Aldric — Personnage [[${aldric.id}]]`))
  assert.ok(sent.includes(`frère de Jojo [[${jojo.id}]]`))
  assert.ok(sent.includes('« Le couronnement »'))
  assert.ok(sent.endsWith('Question : Qui est aldric ?'))
})

test('cohérence : âge et mort à la date de la scène, réponse structurée', async () => {
  const { store, settings } = setup()
  const axel = store.createEntity('character', 'Axel')
  store.updateEntity(axel.id, { fields: { birth: { y: 100 }, death: { y: 130 } } })
  const scene = store.story.create(null, 'scene', 'Le retour')
  store.story.update(scene.id, { storyDate: { y: 140 }, present: [axel.id], content: doc(axel ? { id: axel.id } : '', ' rentre au village.') })

  const reply = {
    issues: [
      { severity: 'error', quote: 'Axel rentre au village.', problem: 'Axel est mort en 130.', entityIds: [`[[${axel.id}]]`, 'inconnu'], suggestion: 'Déplacer la scène.' }
    ]
  }
  const api = await mockApi(() => ({ text: JSON.stringify(reply) }))
  const ai = new AiService(settings, vault, { baseURL: api.url })
  ai.configure({ enabled: true, apiKey: 'sk-test' })
  const res = await ai.check(store, { kind: 'story', id: scene.id })
  await api.close()

  assert.ok(res.ok, !res.ok ? res.error : '')
  assert.equal(res.value.issues.length, 1)
  assert.deepEqual(res.value.issues[0].entityIds, [axel.id])
  assert.deepEqual(res.value.storyIds, [scene.id])
  const { body } = api.calls[0]
  const cfg = body.output_config as { effort: string; format: { type: string } }
  assert.equal(cfg.effort, 'high')
  assert.equal(cfg.format.type, 'json_schema')
  const sent = userText(body)
  assert.ok(sent.includes('déjà mort(e)'))
  assert.ok(sent.includes('<a_verifier>'))
  assert.ok(sent.includes(`Présents : Axel [[${axel.id}]]`))
})

test('extraction : types, champs et doublons validés', async () => {
  const { store, settings } = setup()
  const port = store.createEntity('place', 'Port-Sel')
  const reply = {
    entities: [
      { name: 'Mira', typeId: 'character', aliases: ['La Rousse'], summary: 'Contrebandière.', fields: [{ key: 'inexistant', value: 'x' }], existingId: '', note: '' },
      { name: 'Port-Sel', typeId: 'place', aliases: [], summary: 'Port.', fields: [], existingId: port.id, note: 'Déjà connu' },
      { name: 'Truc', typeId: 'pas-un-type', aliases: [], summary: '', fields: [], existingId: 'faux', note: '' }
    ]
  }
  const api = await mockApi(() => ({ text: JSON.stringify(reply) }))
  const ai = new AiService(settings, vault, { baseURL: api.url })
  ai.configure({ enabled: true, apiKey: 'sk-test' })
  const res = await ai.extract(store, 'Mira, dite la Rousse, débarque à Port-Sel.')
  await api.close()

  assert.ok(res.ok, !res.ok ? res.error : '')
  const [mira, p, truc] = res.value
  assert.equal(mira.typeId, 'character')
  assert.deepEqual(mira.fields, [])
  assert.deepEqual(mira.aliases, ['La Rousse'])
  assert.equal(p.existingId, port.id)
  assert.equal(truc.typeId, null)
  assert.equal(truc.existingId, null)
})

test('erreurs et modèles sans secours', async () => {
  const { store, settings } = setup()
  const api = await mockApi(() => ({ status: 401, error: 'invalid x-api-key' }))
  const ai = new AiService(settings, vault, { baseURL: api.url })
  ai.configure({ enabled: true, apiKey: 'sk-mauvaise', model: 'claude-haiku-5-5' })
  const res = await ai.suggest(store, 'free', null, 'Des idées de fêtes')
  await api.close()
  assert.equal(res.ok, false)
  assert.match(!res.ok ? res.error : '', /Clé API refusée/)
  assert.equal(api.calls[0].body.model, 'claude-haiku-5-5')
  assert.equal(api.calls[0].body.fallbacks, undefined)
})

test('recherche du contexte : mots-clés et noms sans accents', () => {
  const { store } = setup()
  const e = store.createEntity('character', 'Élise de Brume')
  store.updateEntity(e.id, { aliases: ['la Veuve'] })
  const ctx = new LoreContext(store)
  assert.deepEqual(keywords('Que fait la veuve dans le port ?'), ['veuve', 'port'])
  assert.deepEqual(ctx.namedIn('Où vit elise de brume ?'), [e.id])
  assert.deepEqual(ctx.namedIn('Et la Veuve ?'), [e.id])
  assert.deepEqual(ctx.namedIn('Élisabeth'), [])
})

// ───────────── Fournisseurs compatibles OpenAI (GPT, Gemini, local, autres) ─────────────

type CompatReply = { text: string; finish?: string } | { status: number; error: string }

async function mockCompat(reply: (body: Record<string, unknown>, n: number) => CompatReply) {
  const calls: Captured[] = []
  const server = createServer((req, res) => {
    let raw = ''
    req.on('data', (c) => (raw += c))
    req.on('end', () => {
      if (req.method === 'GET' && req.url === '/v1/models') {
        calls.push({ body: {}, headers: req.headers })
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ object: 'list', data: [{ id: 'qwen3:8b' }, { id: 'models/gemini-x' }, { id: 'llama3.1' }] }))
        return
      }
      const body = JSON.parse(raw) as Record<string, unknown>
      calls.push({ body, headers: req.headers })
      const r = reply(body, calls.length)
      if ('status' in r) {
        res.writeHead(r.status, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ error: { message: r.error } }))
        return
      }
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      // Morceaux de 7 caractères : les balises <think> sont coupées en plein milieu.
      for (let i = 0; i < r.text.length; i += 7) {
        res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: r.text.slice(i, i + 7) }, finish_reason: null }] })}\n\n`)
      }
      res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: r.finish ?? 'stop' }] })}\n\n`)
      res.end('data: [DONE]\n\n')
    })
  })
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`
  return { url, calls, close: () => new Promise<void>((ok) => server.close(() => ok())) }
}

test('modèle local : flux, réflexions masquées, liste des modèles, contexte réduit', async () => {
  const { store, settings } = setup()
  const aldric = store.createEntity('character', 'Aldric')
  const api = await mockCompat(() => ({ text: `<think>Voyons le lore…</think>Aldric [[${aldric.id}]] est roi.` }))
  const deltas: string[] = []
  const ai = new AiService(settings, vault, { onDelta: (_id, t) => deltas.push(t) })
  ai.configure({ enabled: true, provider: 'local', baseURL: api.url })
  const missing = await ai.ask(store, 'Qui est Aldric ?', [])
  assert.match(!missing.ok ? missing.error : '', /Choisissez un modèle/)

  const models = await ai.models()
  assert.deepEqual(models.ok && models.value, ['gemini-x', 'llama3.1', 'qwen3:8b'])
  ai.configure({ model: 'qwen3:8b' })
  const res = await ai.ask(store, 'Qui est Aldric ?', [], 'r')
  await api.close()
  assert.ok(res.ok, !res.ok ? res.error : '')
  assert.equal(res.value.text, `Aldric [[${aldric.id}]] est roi.`)
  assert.equal(deltas.join(''), res.value.text)
  const { body, headers } = api.calls.at(-1)!
  assert.equal(body.model, 'qwen3:8b')
  assert.equal(body.stream, true)
  assert.equal(headers.authorization, undefined)
  const msgs = body.messages as { role: string; content: string }[]
  assert.equal(msgs[0].role, 'system')
  assert.ok(msgs[0].content.includes('assistant d\'écriture'))
  assert.equal(ai.status().provider, 'local')
})

test('GPT / Gemini / autre : clé, JSON entouré de texte, repli sans response_format', async () => {
  const { store, settings } = setup()
  const scene = store.story.create(null, 'scene', 'Scène')
  const issues = { issues: [{ severity: 'warning', quote: '', problem: 'Bizarre.', entityIds: [], suggestion: '' }] }
  // Le serveur refuse response_format la première fois, puis répond avec du JSON dans un bloc ```json.
  const api = await mockCompat((body) =>
    body.response_format ? { status: 400, error: 'response_format non pris en charge' } : { text: `Voici :\n\`\`\`json\n${JSON.stringify(issues)}\n\`\`\`` }
  )
  const ai = new AiService(settings, vault)
  ai.configure({ enabled: true, provider: 'custom', baseURL: api.url, model: 'mistral-large', apiKey: 'cle-perso-9876' })
  const res = await ai.check(store, { kind: 'story', id: scene.id })
  assert.ok(res.ok, !res.ok ? res.error : '')
  assert.equal(res.value.issues[0].problem, 'Bizarre.')
  assert.equal(api.calls.length, 2)
  assert.equal(api.calls[0].headers.authorization, 'Bearer cle-perso-9876')
  const sys = (api.calls[1].body.messages as { content: string }[])[0].content
  assert.ok(sys.includes('Réponds uniquement par un objet JSON'))

  // Chaque fournisseur garde sa clé ; GPT sans clé : message clair, rien n'est envoyé.
  const before = api.calls.length
  const st = ai.configure({ provider: 'openai', model: 'gpt-test' })
  assert.equal(st.hasSavedKey, false)
  assert.equal(st.providers.custom.keyHint, '…9876')
  const prev = process.env.OPENAI_API_KEY
  delete process.env.OPENAI_API_KEY
  const nokey = await ai.suggest(store, 'free', null, 'idées')
  if (prev) process.env.OPENAI_API_KEY = prev
  assert.match(!nokey.ok ? nokey.error : '', /Ajoutez votre clé GPT/)
  assert.equal(api.calls.length, before)
  // L'adresse d'OpenAI ou de Gemini n'est pas modifiable.
  assert.equal(ai.configure({ baseURL: 'http://ailleurs' }).baseURL, 'https://api.openai.com/v1')

  // Erreur de clé
  const bad = await mockCompat(() => ({ status: 401, error: 'Incorrect API key' }))
  ai.configure({ provider: 'custom', baseURL: bad.url })
  const denied = await ai.suggest(store, 'free', null, 'idées')
  await bad.close()
  await api.close()
  assert.match(!denied.ok ? denied.error : '', /Clé API refusée \(Incorrect API key\)/)
})

test('serveur local éteint et anciens réglages', async () => {
  const { store, settings } = setup()
  const ai = new AiService(settings, vault)
  ai.configure({ enabled: true, provider: 'local', baseURL: 'http://127.0.0.1:9/v1', model: 'llama3.1' })
  const res = await ai.ask(store, 'Bonjour', [])
  assert.match(!res.ok ? res.error : '', /serveur local .*Ollama ou LM Studio/)

  // Réglages enregistrés par la première version (Claude seulement).
  const { writeFileSync } = await import('node:fs')
  writeFileSync(settings, JSON.stringify({ enabled: true, model: 'claude-sonnet-5-5', key: vault.encrypt('sk-ant-vieux-0001') }))
  const old = new AiService(settings, vault).status()
  assert.equal(old.provider, 'anthropic')
  assert.equal(old.model, 'claude-sonnet-5-5')
  assert.equal(old.keyHint, '…0001')
})
