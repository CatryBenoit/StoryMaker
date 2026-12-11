import { useEffect, useMemo, useState } from 'react'
import type { RichNode } from '@shared/types'
import {
  EMPTY_LANGUAGE,
  GENERATORS,
  NAME_CULTURES,
  PARTS_OF_SPEECH,
  applyAffix,
  generate,
  generateWord,
  makeRand,
  normalizeLanguage,
  type Affix,
  type GeneratorId,
  type Generated,
  type LanguageData,
  type LexEntry
} from '@shared/generators'
import { DEFAULT_QUESTIONS, SYSTEM_TEMPLATES, questionsFor, type Question } from '@shared/questionnaires'
import { api, errorMessage } from '../api'
import { typeLook, useWorkspace, ws } from '../state'
import { ui } from './Dialogs'

type Tab = 'generators' | 'languages' | 'systems' | 'questions'

/** Langues construites du projet (fiches « Langue » avec un constructeur rempli). */
function useProjectLanguages() {
  const state = useWorkspace()
  const [langs, setLangs] = useState<{ id: string; name: string; data: LanguageData }[]>([])
  useEffect(() => {
    const ids = state.entities.filter((e) => e.typeId === 'language').map((e) => e.id)
    Promise.all(ids.map((id) => api.entities.get(id))).then((list) =>
      setLangs(list.filter((e) => e && e.fields._language).map((e) => ({ id: e!.id, name: e!.name, data: normalizeLanguage(e!.fields._language) })))
    )
  }, [state.entities])
  return langs
}

export function ToolsView() {
  const [tab, setTab] = useState<Tab>('generators')
  return (
    <div className="tools-view">
      <div className="row space">
        <h1>🧰 Outils de création</h1>
        <div className="row gap">
          {(
            [
              ['generators', '🎲 Générateurs'],
              ['languages', '🗣️ Langues'],
              ['systems', '⚙️ Systèmes du monde'],
              ['questions', '❓ Questionnaires']
            ] as const
          ).map(([id, label]) => (
            <button key={id} className={`btn small ${tab === id ? 'primary' : ''}`} onClick={() => setTab(id)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      {tab === 'generators' && <Generators />}
      {tab === 'languages' && <Languages />}
      {tab === 'systems' && <Systems />}
      {tab === 'questions' && <QuestionLists />}
    </div>
  )
}

// ───────────── Générateurs ─────────────

function Generators() {
  const state = useWorkspace()
  const langs = useProjectLanguages()
  const [gen, setGen] = useState<GeneratorId>('name')
  const [culture, setCulture] = useState(NAME_CULTURES[0].id)
  const [results, setResults] = useState<(Generated & { key: number; created?: string })[]>([])
  const [nameType, setNameType] = useState<string>('character')

  const language = useMemo(
    () => langs.find((l) => l.id === culture)?.data ?? NAME_CULTURES.find((c) => c.id === culture)?.language ?? NAME_CULTURES[0].language,
    [langs, culture]
  )

  const run = () => {
    const rand = makeRand(Date.now())
    const pickRefs = (typeId: string) => state.entities.filter((e) => e.typeId === typeId).map((e) => ({ id: e.id, name: e.name }))
    const ctx = { characters: pickRefs('character'), places: pickRefs('place'), factions: pickRefs('faction') }
    const count = gen === 'name' ? 16 : 6
    // Pas deux fois le même résultat dans une série.
    const seen = new Set<string>()
    const out: (Generated & { key: number })[] = []
    for (let i = 0; out.length < count && i < count * 10; i++) {
      const r = generate(gen, language, rand, ctx)
      if (seen.has(r.summary)) continue
      seen.add(r.summary)
      out.push({ ...r, key: Date.now() + i })
    }
    setResults(out)
  }
  useEffect(run, [gen, culture]) // eslint-disable-line react-hooks/exhaustive-deps

  const create = async (r: Generated & { key: number }) => {
    try {
      const typeId = gen === 'name' ? nameType || null : r.typeId
      const e = await api.entities.create(typeId, r.title)
      const fields = typeId === r.typeId ? r.fields : {}
      const saved = await api.entities.update(e.id, { fields, content: r.content as RichNode | null })
      ws.upsertEntity(saved)
      setResults((list) => list.map((x) => (x.key === r.key ? { ...x, created: saved.id } : x)))
      ui.toast(`Fiche « ${saved.name} » créée`)
    } catch (err) {
      ui.toast(errorMessage(err), 'error')
    }
  }

  return (
    <div className="generators">
      <div className="gen-tabs">
        {GENERATORS.map((g) => (
          <button key={g.id} className={`gen-tab ${gen === g.id ? 'active' : ''}`} onClick={() => setGen(g.id)}>
            <span className="gen-icon">{g.icon}</span>
            <b>{g.name}</b>
            <span className="muted small">{g.description}</span>
          </button>
        ))}
      </div>
      <div className="row gap wrap gen-options">
        <label className="row gap small">
          Culture
          <select className="input small" value={culture} onChange={(e) => setCulture(e.target.value)}>
            <optgroup label="Fournies">
              {NAME_CULTURES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} — {c.description}
                </option>
              ))}
            </optgroup>
            {langs.length > 0 && (
              <optgroup label="Tes langues">
                {langs.map((l) => (
                  <option key={l.id} value={l.id}>
                    🗣️ {l.name}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </label>
        {gen === 'name' && (
          <label className="row gap small">
            Créer comme
            <select className="input small" value={nameType} onChange={(e) => setNameType(e.target.value)}>
              {state.types.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.icon} {t.name}
                </option>
              ))}
              <option value="">📝 Fiche libre</option>
            </select>
          </label>
        )}
        <button className="btn primary small" onClick={run}>
          🎲 Relancer
        </button>
      </div>
      <div className={`gen-results ${gen === 'name' ? 'names' : ''}`}>
        {results.map((r) => (
          <div key={r.key} className="gen-card">
            <div className="row space">
              <b>{r.title}</b>
              {r.created ? (
                <button className="link-btn small" onClick={() => ws.openEntity(r.created!)}>
                  ✓ ouvrir la fiche
                </button>
              ) : (
                <button className="btn small" onClick={() => create(r)}>
                  + Fiche
                </button>
              )}
            </div>
            {gen !== 'name' && <div className="gen-summary">{r.summary}</div>}
          </div>
        ))}
      </div>
    </div>
  )
}

// ───────────── Langues ─────────────

function Languages() {
  const state = useWorkspace()
  const langs = useProjectLanguages()
  const languageFiches = state.entities.filter((e) => e.typeId === 'language')

  const create = async () => {
    const name = await ui.prompt('Nouvelle langue', '', 'Ex. : Vieux-sylvain')
    if (!name) return
    const base = await ui.choose(
      'Point de départ',
      'Tu pourras tout modifier ensuite : consonnes, voyelles, syllabes.',
      [...NAME_CULTURES.map((c) => ({ label: `${c.name} — ${c.description}`, value: c.id })), { label: 'Phonologie simple', value: '' }]
    )
    if (base === null) return
    const data = NAME_CULTURES.find((c) => c.id === base)?.language ?? EMPTY_LANGUAGE
    const e = await api.entities.create('language', name)
    const saved = await api.entities.update(e.id, { fields: { _language: { ...data, lexicon: [], affixes: [] } } })
    ws.upsertEntity(saved)
    ws.openEntity(saved.id)
  }

  return (
    <div className="languages">
      <p className="muted">
        Une langue construite se règle dans sa fiche (section « Constructeur de langue ») : sons, structure des syllabes, lexique et règles de formation des mots. Elle
        alimente ensuite le générateur de noms.
      </p>
      <button className="btn primary" onClick={create}>
        + Nouvelle langue
      </button>
      <div className="lang-list">
        {languageFiches.map((e) => {
          const l = langs.find((x) => x.id === e.id)
          const rand = makeRand(e.name.length * 7919)
          return (
            <button key={e.id} className="lang-card" onClick={() => ws.openEntity(e.id)}>
              <b>🗣️ {e.name}</b>
              {l ? (
                <>
                  <span className="muted small">
                    {l.data.consonants.length} consonnes · {l.data.vowels.length} voyelles · {l.data.lexicon.length} mots au lexique · {l.data.affixes.length} affixes
                  </span>
                  <span className="lang-sample">{Array.from({ length: 6 }, () => generateWord(l.data, rand)).join(' · ')}</span>
                </>
              ) : (
                <span className="muted small">Constructeur pas encore utilisé.</span>
              )}
            </button>
          )
        })}
      </div>
    </div>
  )
}

/** Section « Constructeur de langue » d'une fiche Langue. */
export function LanguageBuilder({ value, onChange }: { value: unknown; onChange: (data: LanguageData) => void }) {
  const lang = useMemo(() => normalizeLanguage(value ?? EMPTY_LANGUAGE), [value])
  const [seed, setSeed] = useState(1)
  const [filter, setFilter] = useState('')
  const [derive, setDerive] = useState({ word: '', affix: '' })
  const samples = useMemo(() => {
    const rand = makeRand(seed * 104729)
    return Array.from({ length: 12 }, () => generateWord(lang, rand))
  }, [lang, seed])
  const set = (patch: Partial<LanguageData>) => onChange({ ...lang, ...patch })
  const listField = (label: string, key: 'consonants' | 'vowels' | 'patterns' | 'forbidden', hint: string) => (
    <label className="field">
      <span className="field-label">{label}</span>
      <input
        className="input"
        key={lang[key].join(' ')}
        defaultValue={lang[key].join(' ')}
        placeholder={hint}
        onBlur={(e) => set({ [key]: e.target.value.split(/[\s,]+/).filter(Boolean) } as Partial<LanguageData>)}
      />
    </label>
  )
  const addWord = (word: string, meaning = '') => set({ lexicon: [...lang.lexicon, { id: crypto.randomUUID(), word, meaning, pos: 'nom', note: '' }] })
  const editWord = (id: string, patch: Partial<LexEntry>) => set({ lexicon: lang.lexicon.map((w) => (w.id === id ? { ...w, ...patch } : w)) })
  const editAffix = (id: string, patch: Partial<Affix>) => set({ affixes: lang.affixes.map((a) => (a.id === id ? { ...a, ...patch } : a)) })
  const shown = lang.lexicon.filter((w) => !filter || `${w.word} ${w.meaning}`.toLowerCase().includes(filter.toLowerCase()))
  const dWord = lang.lexicon.find((w) => w.id === derive.word)
  const dAffix = lang.affixes.find((a) => a.id === derive.affix)

  return (
    <div className="lang-builder">
      <h3 className="section-title">Constructeur de langue</h3>
      <div className="lang-grid">
        {listField('Consonnes', 'consonants', 'k t r th sh…')}
        {listField('Voyelles', 'vowels', 'a e i ou…')}
        {listField('Syllabes (C = consonne, V = voyelle)', 'patterns', 'CV CVC V')}
        {listField('Suites interdites', 'forbidden', 'kk thr…')}
        <label className="field">
          <span className="field-label">Syllabes par mot</span>
          <span className="row gap">
            <input className="input small lang-num" type="number" min={1} max={6} value={lang.minSyllables} onChange={(e) => set({ minSyllables: Number(e.target.value) })} />
            à
            <input className="input small lang-num" type="number" min={1} max={8} value={lang.maxSyllables} onChange={(e) => set({ maxSyllables: Number(e.target.value) })} />
          </span>
        </label>
      </div>
      <div className="lang-samples">
        <span className="muted small">Exemples (clic = ajouter au lexique) :</span>
        {samples.map((w, i) => (
          <button key={`${w}${i}`} className="chip" onClick={() => addWord(w)}>
            {w}
          </button>
        ))}
        <button className="btn small ghost" onClick={() => setSeed((s) => s + 1)}>
          🎲
        </button>
      </div>

      <h4 className="row space">
        <span>Lexique ({lang.lexicon.length})</span>
        <input className="input small" placeholder="Chercher un mot ou un sens…" value={filter} onChange={(e) => setFilter(e.target.value)} />
      </h4>
      <table className="lex-table">
        <thead>
          <tr>
            <th>Mot</th>
            <th>Sens</th>
            <th>Nature</th>
            <th>Note</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {shown.map((w) => (
            <tr key={w.id}>
              <td>
                <input className="input small lex-word" value={w.word} onChange={(e) => editWord(w.id, { word: e.target.value })} />
              </td>
              <td>
                <input className="input small" value={w.meaning} placeholder="traduction" onChange={(e) => editWord(w.id, { meaning: e.target.value })} />
              </td>
              <td>
                <select className="input small" value={w.pos} onChange={(e) => editWord(w.id, { pos: e.target.value as LexEntry['pos'] })}>
                  {PARTS_OF_SPEECH.map((p) => (
                    <option key={p}>{p}</option>
                  ))}
                </select>
              </td>
              <td>
                <input className="input small" value={w.note} onChange={(e) => editWord(w.id, { note: e.target.value })} />
              </td>
              <td>
                <button className="chip-x" onClick={() => set({ lexicon: lang.lexicon.filter((x) => x.id !== w.id) })}>
                  ×
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <button className="btn small" onClick={() => addWord(generateWord(lang, makeRand(Date.now())))}>
        + Mot
      </button>

      <h4>Affixes (règles de formation)</h4>
      {lang.affixes.map((a) => (
        <div key={a.id} className="row gap affix-row">
          <select className="input small" value={a.kind} onChange={(e) => editAffix(a.id, { kind: e.target.value as Affix['kind'] })}>
            <option value="prefix">Préfixe</option>
            <option value="suffix">Suffixe</option>
          </select>
          <input className="input small lex-word" value={a.form} placeholder={a.kind === 'prefix' ? 'an-' : '-ith'} onChange={(e) => editAffix(a.id, { form: e.target.value })} />
          <input className="input small grow" value={a.meaning} placeholder="sens : pluriel, lieu de…, petit…" onChange={(e) => editAffix(a.id, { meaning: e.target.value })} />
          <button className="chip-x" onClick={() => set({ affixes: lang.affixes.filter((x) => x.id !== a.id) })}>
            ×
          </button>
        </div>
      ))}
      <button className="btn small" onClick={() => set({ affixes: [...lang.affixes, { id: crypto.randomUUID(), form: '', kind: 'suffix', meaning: '' }] })}>
        + Affixe
      </button>

      {lang.lexicon.length > 0 && lang.affixes.length > 0 && (
        <div className="derive row gap wrap">
          <span className="muted small">Dériver :</span>
          <select className="input small" value={derive.word} onChange={(e) => setDerive((d) => ({ ...d, word: e.target.value }))}>
            <option value="">mot…</option>
            {lang.lexicon.map((w) => (
              <option key={w.id} value={w.id}>
                {w.word} ({w.meaning || '?'})
              </option>
            ))}
          </select>
          +
          <select className="input small" value={derive.affix} onChange={(e) => setDerive((d) => ({ ...d, affix: e.target.value }))}>
            <option value="">affixe…</option>
            {lang.affixes.map((a) => (
              <option key={a.id} value={a.id}>
                {a.form} ({a.meaning || '?'})
              </option>
            ))}
          </select>
          {dWord && dAffix && (
            <>
              = <b className="derived">{applyAffix(dWord.word, dAffix)}</b>
              <button className="btn small" onClick={() => addWord(applyAffix(dWord.word, dAffix), [dWord.meaning, dAffix.meaning].filter(Boolean).join(' + '))}>
                Ajouter au lexique
              </button>
            </>
          )}
        </div>
      )}
    </div>
  )
}

// ───────────── Systèmes du monde ─────────────

function Systems() {
  const state = useWorkspace()
  const systems = state.entities.filter((e) => e.typeId === 'system')
  const create = async (t: (typeof SYSTEM_TEMPLATES)[number]) => {
    const name = await ui.prompt(`Nouveau système : ${t.domain}`, '', 'Ex. : La Résonance, Les guildes de l’eau…')
    if (!name) return
    // Les questions guides vont dans les notes, sous un titre par partie.
    const labels = { sources: 'Sources', rules: 'Règles', limits: 'Limites', costs: 'Coûts', exceptions: 'Exceptions' } as const
    const content: RichNode = {
      type: 'doc',
      content: (Object.keys(labels) as (keyof typeof labels)[]).flatMap((k) => [
        { type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text: labels[k] }] },
        { type: 'bulletList', content: t.prompts[k].map((p) => ({ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: p }] }] })) }
      ])
    }
    try {
      const e = await api.entities.create('system', name)
      const saved = await api.entities.update(e.id, { fields: { domain: t.domain }, content })
      ws.upsertEntity(saved)
      ws.openEntity(saved.id)
    } catch (err) {
      ui.toast(errorMessage(err), 'error')
    }
  }
  return (
    <div className="systems">
      <p className="muted">
        Un modèle crée une fiche « Système du monde » avec ses champs (sources, règles, limites, coûts, exceptions) et des questions guides dans les notes.
      </p>
      <div className="system-templates">
        {SYSTEM_TEMPLATES.map((t) => (
          <button key={t.domain} className="system-card" onClick={() => create(t)}>
            <span className="gen-icon">{t.icon}</span>
            <b>{t.domain}</b>
            <span className="muted small">{t.description}</span>
          </button>
        ))}
      </div>
      {systems.length > 0 && (
        <>
          <h3 className="section-title">Systèmes du projet</h3>
          <div className="chips">
            {systems.map((s) => (
              <button key={s.id} className="chip" onClick={() => ws.openEntity(s.id)}>
                ⚙️ {s.name}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

// ───────────── Questionnaires ─────────────

export function useQuestions() {
  const [custom, setCustom] = useState<Record<string, Question[]>>({})
  useEffect(() => {
    api.tools.questions().then(setCustom)
  }, [])
  return [custom, setCustom] as const
}

function QuestionLists() {
  const state = useWorkspace()
  const [custom, setCustom] = useQuestions()
  const [typeId, setTypeId] = useState(state.types[0]?.id ?? 'character')
  const list = questionsFor(typeId, custom)
  const save = async (next: Question[] | null) => setCustom(await api.tools.saveQuestions(typeId, next))
  const look = typeLook(state, typeId)
  return (
    <div className="question-lists">
      <p className="muted">Questions posées dans chaque fiche de ce type (section « Questionnaire »). Les réponses sont enregistrées dans la fiche et trouvées par la recherche.</p>
      <div className="row gap wrap">
        {state.types.map((t) => (
          <button key={t.id} className={`chip ${t.id === typeId ? 'active' : ''}`} onClick={() => setTypeId(t.id)}>
            {t.icon} {t.name} <span className="muted small">{questionsFor(t.id, custom).length}</span>
          </button>
        ))}
      </div>
      <h3 className="section-title">
        {look.icon} {look.name}
      </h3>
      {list.map((q, i) => (
        <div key={q.id} className="row gap question-row">
          <span className="muted small">{i + 1}.</span>
          <input
            className="input grow"
            defaultValue={q.text}
            onBlur={(e) => e.target.value !== q.text && save(list.map((x) => (x.id === q.id ? { ...x, text: e.target.value } : x)))}
          />
          <button className="chip-x" onClick={() => save(list.filter((x) => x.id !== q.id))}>
            ×
          </button>
        </div>
      ))}
      <div className="row gap">
        <button
          className="btn small"
          onClick={async () => {
            const text = await ui.prompt('Nouvelle question', '', 'Ex. : Comment ce peuple enterre-t-il ses morts ?')
            if (text) save([...list, { id: crypto.randomUUID(), text }])
          }}
        >
          + Question
        </button>
        {custom[typeId] && DEFAULT_QUESTIONS[typeId] && (
          <button className="link-btn small" onClick={() => save(null)}>
            revenir aux questions fournies
          </button>
        )}
      </div>
    </div>
  )
}

/** Section « Questionnaire » d'une fiche : questions du type et réponses. */
export function Questionnaire({ typeId, answers, onChange }: { typeId: string | null; answers: unknown; onChange: (a: Record<string, string>) => void }) {
  const [custom] = useQuestions()
  const [open, setOpen] = useState(false)
  const list = questionsFor(typeId, custom)
  if (!list.length) return null
  const values = (answers && typeof answers === 'object' ? answers : {}) as Record<string, string>
  const done = list.filter((q) => values[q.id]?.trim()).length
  return (
    <div className="questionnaire">
      <button className="section-title link-btn" onClick={() => setOpen((o) => !o)}>
        {open ? '▾' : '▸'} Questionnaire <span className="muted small">({done}/{list.length} réponses)</span>
      </button>
      {open && (
        <div className="question-list">
          {list.map((q) => (
            <label key={q.id} className="field">
              <span className="field-label question-text">{q.text}</span>
              <textarea className="input" rows={2} value={values[q.id] ?? ''} onChange={(e) => onChange({ ...values, [q.id]: e.target.value })} />
            </label>
          ))}
          <button className="link-btn small" onClick={() => ws.show({ kind: 'tools' })}>
            modifier les questions
          </button>
        </div>
      )}
    </div>
  )
}
