import type { RichNode } from './types'

// Outils de création : langues construites et générateurs aléatoires.
// Tout est déterministe à partir d'une graine, pour pouvoir tester.

export type Rand = () => number

/** Générateur pseudo-aléatoire (mulberry32). */
export function makeRand(seed = Date.now()): Rand {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export const pick = <T,>(rand: Rand, list: readonly T[]): T => list[Math.floor(rand() * list.length)]
const between = (rand: Rand, min: number, max: number) => min + Math.floor(rand() * (max - min + 1))
const cap = (s: string) => (s ? s[0].toLocaleUpperCase('fr') + s.slice(1) : s)

// ───────────── Langues construites ─────────────

export type PartOfSpeech = 'nom' | 'verbe' | 'adjectif' | 'adverbe' | 'nom propre' | 'autre'
export const PARTS_OF_SPEECH: PartOfSpeech[] = ['nom', 'verbe', 'adjectif', 'adverbe', 'nom propre', 'autre']

export interface LexEntry {
  id: string
  word: string
  meaning: string
  pos: PartOfSpeech
  note: string
}

export interface Affix {
  id: string
  form: string
  kind: 'prefix' | 'suffix'
  meaning: string
}

export interface LanguageData {
  /** Consonnes (une entrée peut faire plusieurs lettres : « th », « kh »). */
  consonants: string[]
  vowels: string[]
  /** Structures de syllabe, ex. « CV », « CVC », « V ». */
  patterns: string[]
  minSyllables: number
  maxSyllables: number
  /** Suites de lettres interdites. */
  forbidden: string[]
  lexicon: LexEntry[]
  affixes: Affix[]
}

export const EMPTY_LANGUAGE: LanguageData = {
  consonants: ['k', 't', 'r', 'l', 'm', 'n', 's', 'v'],
  vowels: ['a', 'e', 'i', 'o', 'u'],
  patterns: ['CV', 'CVC', 'V'],
  minSyllables: 2,
  maxSyllables: 3,
  forbidden: [],
  lexicon: [],
  affixes: []
}

/** Nettoie des données venant de la base ou d'une saisie. */
export function normalizeLanguage(raw: unknown): LanguageData {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<LanguageData>
  const list = (v: unknown, fallback: string[]) => {
    const out = Array.isArray(v) ? v.map((x) => String(x).trim()).filter(Boolean) : []
    return out.length ? [...new Set(out)] : fallback
  }
  const min = Math.max(1, Math.min(6, Math.round(Number(r.minSyllables) || EMPTY_LANGUAGE.minSyllables)))
  const max = Math.max(min, Math.min(8, Math.round(Number(r.maxSyllables) || EMPTY_LANGUAGE.maxSyllables)))
  return {
    consonants: list(r.consonants, EMPTY_LANGUAGE.consonants),
    vowels: list(r.vowels, EMPTY_LANGUAGE.vowels),
    patterns: list(r.patterns, EMPTY_LANGUAGE.patterns)
      .map((p) => p.toUpperCase().replace(/[^CV]/g, ''))
      .filter(Boolean),
    minSyllables: min,
    maxSyllables: max,
    forbidden: Array.isArray(r.forbidden) ? r.forbidden.map((x) => String(x).trim()).filter(Boolean) : [],
    lexicon: Array.isArray(r.lexicon) ? r.lexicon : [],
    affixes: Array.isArray(r.affixes) ? r.affixes : []
  }
}

/** Invente un mot qui respecte la phonologie de la langue. */
export function generateWord(lang: LanguageData, rand: Rand): string {
  const l = normalizeLanguage(lang)
  let word = ''
  for (let attempt = 0; attempt < 30; attempt++) {
    const n = between(rand, l.minSyllables, l.maxSyllables)
    word = ''
    for (let i = 0; i < n; i++) {
      for (const slot of pick(rand, l.patterns)) word += slot === 'C' ? pick(rand, l.consonants) : pick(rand, l.vowels)
    }
    const lower = word.toLowerCase()
    // Pas de lettre triplée, pas de suite interdite.
    if (/(.)\1\1/.test(lower)) continue
    // Pas plus de deux voyelles d'affilée (« eiaya » est imprononçable).
    if (/[aeiouyäëïöüéèâêîôû]{3,}/.test(lower)) continue
    if (l.forbidden.some((f) => lower.includes(f.toLowerCase()))) continue
    break
  }
  return word
}

/** Ajoute un préfixe ou un suffixe en évitant les doublons de lettres à la jointure. */
export function applyAffix(word: string, affix: Pick<Affix, 'form' | 'kind'>): string {
  const f = affix.form.replace(/^-|-$/g, '')
  if (affix.kind === 'prefix') return f.slice(-1) === word[0] ? f + word.slice(1) : f + word
  return word.slice(-1) === f[0] ? word + f.slice(1) : word + f
}

/** Cultures fournies pour le générateur de noms (inventées pour StoryMaker). */
export const NAME_CULTURES: { id: string; name: string; description: string; language: LanguageData }[] = [
  {
    id: 'sylvan',
    name: 'Sylvaine',
    description: 'Fluide et chantante : liquides, voyelles longues.',
    language: {
      ...EMPTY_LANGUAGE,
      consonants: ['l', 'r', 'n', 'th', 's', 'v', 'm', 'f', 'dh', 'l', 'r'],
      vowels: ['a', 'e', 'i', 'ae', 'ia', 'o', 'a', 'e'],
      patterns: ['CV', 'CVC', 'V', 'CV'],
      minSyllables: 2,
      maxSyllables: 3,
      forbidden: ['yy', 'thth', 'iai', 'aea']
    }
  },
  {
    id: 'northern',
    name: 'Nordique',
    description: 'Rude et brève : consonnes dures, syllabes fermées.',
    language: {
      ...EMPTY_LANGUAGE,
      consonants: ['k', 'g', 'r', 'th', 'b', 'd', 'h', 'sk', 'v', 'n', 'st'],
      vowels: ['a', 'o', 'u', 'i', 'e', 'ö'],
      patterns: ['CVC', 'CV', 'CVCC'],
      minSyllables: 1,
      maxSyllables: 2,
      forbidden: ['skst', 'stst', 'hh']
    }
  },
  {
    id: 'desert',
    name: 'Des sables',
    description: 'Gutturales et voyelles ouvertes.',
    language: {
      ...EMPTY_LANGUAGE,
      consonants: ['kh', 'z', 'r', 'sh', 'm', 'd', 'h', 'q', 'n', 'j', 's'],
      vowels: ['a', 'aa', 'i', 'ou', 'e'],
      patterns: ['CV', 'CVC', 'CVCV'],
      minSyllables: 2,
      maxSyllables: 3,
      forbidden: ['hkh', 'aaa']
    }
  },
  {
    id: 'imperial',
    name: 'Impériale',
    description: 'Solennelle et régulière, terminaisons sonores.',
    language: {
      ...EMPTY_LANGUAGE,
      consonants: ['c', 't', 'v', 'l', 'r', 'm', 'n', 's', 'p', 'qu', 'd'],
      vowels: ['a', 'e', 'i', 'o', 'u', 'ia', 'io'],
      patterns: ['CV', 'CVC', 'V'],
      minSyllables: 3,
      maxSyllables: 4,
      forbidden: ['quu', 'iai', 'ioio']
    }
  },
  {
    id: 'island',
    name: 'Insulaire',
    description: 'Douce et répétitive, uniquement des syllabes ouvertes.',
    language: {
      ...EMPTY_LANGUAGE,
      consonants: ['k', 'l', 'm', 'n', 'p', 'h', 'w', 't'],
      vowels: ['a', 'e', 'i', 'o', 'u'],
      patterns: ['CV', 'V'],
      minSyllables: 2,
      maxSyllables: 4,
      forbidden: ['ww']
    }
  }
]

export function generateName(lang: LanguageData, rand: Rand): string {
  return cap(generateWord(lang, rand))
}

// ───────────── Générateurs ─────────────

export type GeneratorId = 'name' | 'town' | 'npc' | 'rumor' | 'item'

export const GENERATORS: { id: GeneratorId; name: string; icon: string; description: string }[] = [
  { id: 'name', name: 'Noms', icon: '🔤', description: 'Noms selon la phonétique d’une culture ou d’une de tes langues.' },
  { id: 'town', name: 'Villes', icon: '🏘️', description: 'Bourgs et cités avec leur particularité et leur problème.' },
  { id: 'npc', name: 'PNJ', icon: '🧑', description: 'Personnages secondaires : métier, trait, motivation, secret.' },
  { id: 'rumor', name: 'Rumeurs', icon: '🗣️', description: 'Rumeurs qui citent tes propres fiches.' },
  { id: 'item', name: 'Objets', icon: '🗝️', description: 'Objets remarquables : matière, propriété, histoire.' }
]

/** Fiches existantes que les rumeurs peuvent citer. */
export interface GenContext {
  characters: { id: string; name: string }[]
  places: { id: string; name: string }[]
  factions: { id: string; name: string }[]
}

export interface Generated {
  /** Nom de la fiche créée. */
  title: string
  /** Type de fiche proposé (null = fiche libre). */
  typeId: string | null
  /** Ligne de résumé affichée dans la liste. */
  summary: string
  fields: Record<string, unknown>
  /** Texte de la fiche (avec des mentions @ pour les rumeurs). */
  content: RichNode | null
}

const paragraph = (...parts: (string | { id: string })[]): RichNode => ({
  type: 'paragraph',
  content: parts
    .filter((p) => p !== '')
    .map((p) => (typeof p === 'string' ? { type: 'text', text: p } : { type: 'mention', attrs: { id: p.id, label: null } }))
})
const doc = (...paragraphs: RichNode[]): RichNode => ({ type: 'doc', content: paragraphs })

const TOWN_SIZE = [
  ['Village', 'hameau de quelques familles', 60, 400],
  ['Village', 'village agricole', 300, 1500],
  ['Ville', 'bourg marchand', 1500, 8000],
  ['Ville', 'ville fortifiée', 6000, 30000],
  ['Ville', 'grande cité', 30000, 200000]
] as const
const TOWN_SUFFIX = ['', '', ' -sur-Rive', ' -le-Haut', ' -aux-Pierres', ' Vieux', ' -des-Brumes']
const TOWN_FEATURE = [
  'bâtie sur les ruines d’une ville plus ancienne',
  'célèbre pour son marché nocturne',
  'entourée de vergers à fruits bleus',
  'dont le pont est gardé par une confrérie de passeurs',
  'où l’on frappe encore une monnaie de fer',
  'accrochée à une falaise, reliée par des escaliers de cordes',
  'au cœur d’une forêt que personne ne traverse la nuit',
  'dont les cloches sonnent à chaque marée',
  'où chaque maison porte le blason d’une guilde',
  'construite autour d’un arbre immense'
]
const TOWN_TROUBLE = [
  'Le puits principal s’est tari sans raison.',
  'Deux familles se disputent le titre de maire.',
  'Des disparitions ont lieu les soirs de brouillard.',
  'Un collecteur d’impôts exige un tribut double cette année.',
  'Une secte promet la fin des récoltes.',
  'Des marchands étrangers rachètent toutes les terres.',
  'La garnison a déserté pendant l’hiver.',
  'Une épidémie de sommeil frappe les enfants.',
  'Un monstre a été aperçu près du moulin.',
  'Le seigneur local n’a pas été vu depuis des mois.'
]
const CLIMATES = ['tempéré', 'humide', 'sec', 'froid', 'venteux', 'brumeux', 'chaud']

const OCCUPATIONS = [
  'aubergiste', 'forgeronne', 'passeur', 'herboriste', 'cartographe', 'contrebandière', 'garde de nuit', 'scribe', 'marchand de sel',
  'prêtresse défroquée', 'chasseur de primes', 'tisserande', 'fossoyeur', 'apprentie alchimiste', 'ménestrel', 'pêcheuse', 'mercenaire à la retraite'
]
const TRAITS = [
  'parle trop fort', 'ne regarde jamais dans les yeux', 'collectionne les boutons', 'rit à contretemps', 'cite des proverbes inventés',
  'est d’une politesse glaciale', 'a toujours faim', 'se méfie des chats', 'chante en travaillant', 'compte tout à voix basse'
]
const MOTIVATIONS = [
  'rembourser une dette de jeu', 'retrouver un frère disparu', 'quitter la région au plus vite', 'devenir membre d’une guilde',
  'venger un ancien maître', 'protéger son commerce', 'prouver sa valeur à sa famille', 'découvrir ce qu’il y a sous la colline',
  'obtenir le pardon d’un crime ancien', 'épouser la personne qu’on lui refuse'
]
const SECRETS = [
  'travaille en secret pour une faction rivale', 'a volé le nom qu’il porte', 'cache un objet maudit sous son lit',
  'est l’héritier illégitime d’une grande maison', 'a vu le meurtre dont tout le monde parle', 'ne sait ni lire ni écrire',
  'doit sa fortune à un pacte', 'a déjà été déclaré mort', 'parle la langue des bêtes', 'a trahi ses anciens compagnons'
]

const RUMOR_TEMPLATES: ((c: Record<'char' | 'char2' | 'place' | 'faction', { id: string } | string>) => (string | { id: string })[])[] = [
  (c) => ['On murmure que ', c.char, ' a été vu à ', c.place, ' en pleine nuit, les mains couvertes de suie.'],
  (c) => ['Il paraît que ', c.faction, ' prépare quelque chose à ', c.place, ' : on y livre des caisses sans marque.'],
  (c) => ['Certains jurent que ', c.char, ' et ', c.char2, ' se connaissaient bien avant les événements.'],
  (c) => ['Selon les marins, ', c.place, ' serait bâtie sur un ancien tombeau.'],
  (c) => ['On dit que ', c.char, ' doit une somme énorme à ', c.faction, '.'],
  (c) => ['Une vieille femme affirme que ', c.char, ' ne vieillit pas.'],
  (c) => ['Les enfants de ', c.place, ' chantent une comptine qui parle de ', c.char, '.'],
  (c) => ['Quelqu’un aurait trahi ', c.faction, ' de l’intérieur, et tous les regards se tournent vers ', c.char, '.']
]
const RUMOR_FALLBACK = { char: ['le vieux passeur', 'la fille du meunier', 'un étranger balafré'], place: ['la tour en ruine', 'le vieux port', 'la colline aux corbeaux'], faction: ['la guilde des marchands', 'la garde', 'un ordre oublié'] }

const ITEM_KIND = ['épée', 'anneau', 'lanterne', 'clé', 'livre', 'bâton', 'miroir', 'cor', 'boussole', 'masque', 'couronne', 'dague', 'coffret', 'amulette']
const ITEM_FEM = new Set(['épée', 'lanterne', 'clé', 'boussole', 'couronne', 'dague', 'amulette'])
const ITEM_MATERIAL = ['fer noir', 'argent terni', 'os poli', 'verre de lave', 'bois flotté', 'bronze vert', 'cristal laiteux', 'or rouge', 'pierre de lune']
// Accord selon le genre de l'objet : P = « Il »/« Elle », e = « »/« e ».
type G = { P: string; e: string; l: string }
const ITEM_POWER: ((g: G) => string)[] = [
  (g) => `${g.P} s’éclaire quand un mensonge est prononcé à proximité.`,
  () => 'Celui qui le porte n’a jamais froid.',
  (g) => `${g.P} murmure le nom de son précédent propriétaire.`,
  (g) => `${g.P} indique toujours la direction de la mer.`,
  (g) => `${g.P} ne peut pas être volé${g.e} : ${g.P.toLowerCase()} revient d’${g.l}-même.`,
  (g) => `${g.P} rend muet celui qui l${g.e ? 'a' : 'e'} touche sans permission.`,
  () => 'Ses gravures changent à chaque pleine lune.',
  (g) => `${g.P} n’a aucun pouvoir, mais tout le monde croit le contraire.`
]
const ITEM_HISTORY: ((g: G) => string)[] = [
  (g) => `Forgé${g.e} pour un roi qui ne l’a jamais porté${g.e}.`,
  (g) => `Retrouvé${g.e} dans l’estomac d’un poisson géant.`,
  (g) => `Mis${g.e ? 'e' : ''} en gage puis perdu${g.e} trois fois en un siècle.`,
  (g) => `Offert${g.e} en dot lors d’un mariage qui a mal fini.`,
  (g) => `Volé${g.e} dans un temple dont on a oublié le dieu.`,
  (g) => `Fabriqué${g.e} par un apprenti, par erreur.`
]

/** Élision devant une voyelle : « que Axel » → « qu’Axel », « de Ombre » → « d’Ombre ». */
function elide(parts: (string | { id: string })[], nameOf: (id: string) => string): (string | { id: string })[] {
  const out = [...parts]
  for (let i = 0; i + 1 < out.length; i++) {
    const cur = out[i]
    const next = out[i + 1]
    if (typeof cur !== 'string') continue
    const word = typeof next === 'string' ? next : nameOf(next.id)
    if (!/^[aeiouyhâàéèêîïôûAEIOUYHÂÀÉÈÊÎÏÔÛ]/.test(word)) continue
    out[i] = cur.replace(/\b(qu|d|l|j|s)e $/i, '$1’').replace(/\bQue $/, 'Qu’')
  }
  return out
}

export function generate(id: GeneratorId, lang: LanguageData, rand: Rand, ctx: GenContext): Generated {
  const name = () => generateName(lang, rand)
  switch (id) {
    case 'name': {
      const n = name()
      return { title: n, typeId: null, summary: n, fields: {}, content: null }
    }
    case 'town': {
      const [kind, label, min, max] = pick(rand, TOWN_SIZE)
      const title = name() + pick(rand, TOWN_SUFFIX).replace(/^ -/, '-')
      const feature = pick(rand, TOWN_FEATURE)
      const trouble = pick(rand, TOWN_TROUBLE)
      const population = Math.round(between(rand, min, max) / 10) * 10
      return {
        title,
        typeId: 'place',
        summary: `${cap(label)} ${feature}. ${trouble}`,
        fields: { kind, population, climate: pick(rand, CLIMATES), description: `${cap(label)} ${feature}.` },
        content: doc(paragraph(`${cap(label)} ${feature}.`), paragraph(`Problème actuel : ${trouble}`))
      }
    }
    case 'npc': {
      const title = name()
      const job = pick(rand, OCCUPATIONS)
      const trait = pick(rand, TRAITS)
      const motivation = pick(rand, MOTIVATIONS)
      const secret = pick(rand, SECRETS)
      return {
        title,
        typeId: 'character',
        summary: `${cap(job)}, ${between(rand, 17, 72)} ans. ${cap(trait)}. Veut ${motivation}.`,
        fields: { status: 'Vivant', personality: `${cap(trait)}.`, goals: cap(motivation) + '.', secrets: cap(secret) + '.' },
        content: doc(paragraph(`${cap(job)}. ${cap(trait)}.`), paragraph(`Veut ${motivation}. En secret, ${secret}.`))
      }
    }
    case 'rumor': {
      const ref = (list: { id: string; name: string }[], fallback: string[], avoid?: string) => {
        const pool = list.filter((x) => x.id !== avoid)
        return pool.length ? { id: pick(rand, pool).id } : pick(rand, fallback)
      }
      const char = ref(ctx.characters, RUMOR_FALLBACK.char)
      const c = {
        char,
        char2: ref(ctx.characters, RUMOR_FALLBACK.char, typeof char === 'string' ? undefined : char.id),
        place: ref(ctx.places, RUMOR_FALLBACK.place),
        faction: ref(ctx.factions, RUMOR_FALLBACK.faction)
      }
      const names = new Map([...ctx.characters, ...ctx.places, ...ctx.factions].map((x) => [x.id, x.name]))
      const parts = elide(pick(rand, RUMOR_TEMPLATES)(c), (id) => names.get(id) ?? '')
      const text = parts.map((p) => (typeof p === 'string' ? p : (names.get(p.id) ?? '?'))).join('')
      return { title: `Rumeur : ${text.length > 50 ? text.slice(0, 48) + '…' : text}`, typeId: null, summary: text, fields: {}, content: doc(paragraph(...parts)) }
    }
    case 'item': {
      const kind = pick(rand, ITEM_KIND)
      const g: G = ITEM_FEM.has(kind) ? { P: 'Elle', e: 'e', l: 'elle' } : { P: 'Il', e: '', l: 'lui' }
      const material = pick(rand, ITEM_MATERIAL)
      const power = pick(rand, ITEM_POWER)(g).replace('Celui qui le porte', g.e ? 'Celui qui la porte' : 'Celui qui le porte')
      const history = pick(rand, ITEM_HISTORY)(g)
      const title = `${cap(kind)} de ${name()}`
      return {
        title,
        typeId: 'item',
        summary: `${cap(kind)} en ${material}. ${power}`,
        fields: { kind: cap(kind), origin: history, powers: power },
        content: doc(paragraph(`${cap(kind)} en ${material}.`), paragraph(power), paragraph(history))
      }
    }
  }
}
