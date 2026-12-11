// Calendrier du monde et calcul des dates.
//
// Une date est enregistrée par ses composantes (année, mois, jour) et non par
// un nombre de jours : modifier la durée d'un mois ne décale donc pas les dates
// déjà saisies. Pour comparer ou placer une date sur la frise, on la convertit
// en « numéro de jour » avec le calendrier courant.

/** Date du monde. Sans mois = toute l'année ; sans jour = tout le mois. */
export interface WorldDate {
  y: number
  /** Mois, à partir de 1. */
  m?: number
  /** Jour du mois, à partir de 1. */
  d?: number
}

export interface CalendarMonth {
  name: string
  days: number
}

export interface Moon {
  id: string
  name: string
  /** Durée d'un cycle complet, en jours. */
  cycle: number
  /** Décalage : nombre de jours écoulés depuis la nouvelle lune au jour 0. */
  offset: number
  color: string
}

export interface Era {
  id: string
  name: string
  /** Abréviation affichée après l'année (ex. « AC »). */
  abbr: string
  /** Première année (absolue) de l'ère. L'ère dure jusqu'au début de la suivante. */
  start: number
  color: string
}

export interface Calendar {
  months: CalendarMonth[]
  weekdays: string[]
  /** Jour de la semaine (index) du jour 1 du mois 1 de l'an 0. */
  weekdayOffset: number
  moons: Moon[]
  eras: Era[]
  /** 'absolute' : « 250 » ; 'era' : années comptées depuis le début de l'ère (« 51 AC »). */
  yearDisplay: 'absolute' | 'era'
}

export const DEFAULT_CALENDAR: Calendar = {
  months: [
    { name: 'Janvier', days: 31 },
    { name: 'Février', days: 28 },
    { name: 'Mars', days: 31 },
    { name: 'Avril', days: 30 },
    { name: 'Mai', days: 31 },
    { name: 'Juin', days: 30 },
    { name: 'Juillet', days: 31 },
    { name: 'Août', days: 31 },
    { name: 'Septembre', days: 30 },
    { name: 'Octobre', days: 31 },
    { name: 'Novembre', days: 30 },
    { name: 'Décembre', days: 31 }
  ],
  weekdays: ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'],
  weekdayOffset: 0,
  moons: [{ id: 'lune', name: 'Lune', cycle: 29.53, offset: 0, color: '#e6e6ea' }],
  eras: [],
  yearDisplay: 'absolute'
}

/** Corrige un calendrier incomplet ou invalide (au moins un mois d'au moins un jour). */
export function normalizeCalendar(c: Partial<Calendar> | null | undefined): Calendar {
  const months = (c?.months ?? []).filter((m) => m && m.name?.trim()).map((m) => ({ name: m.name.trim(), days: Math.max(1, Math.round(Number(m.days) || 1)) }))
  const weekdays = (c?.weekdays ?? []).map((w) => String(w).trim()).filter(Boolean)
  return {
    months: months.length ? months : DEFAULT_CALENDAR.months,
    weekdays: weekdays.length ? weekdays : DEFAULT_CALENDAR.weekdays,
    weekdayOffset: Math.round(Number(c?.weekdayOffset) || 0),
    moons: (c?.moons ?? []).filter((m) => m && Number(m.cycle) > 0).map((m) => ({ ...m, cycle: Number(m.cycle), offset: Number(m.offset) || 0 })),
    eras: [...(c?.eras ?? [])].filter((e) => e && e.name?.trim()).map((e) => ({ ...e, start: Math.round(Number(e.start) || 0) })).sort((a, b) => a.start - b.start),
    yearDisplay: c?.yearDisplay === 'era' ? 'era' : 'absolute'
  }
}

export function yearLength(cal: Calendar): number {
  return cal.months.reduce((s, m) => s + m.days, 0)
}

function monthOffset(cal: Calendar, m: number): number {
  let off = 0
  for (let i = 0; i < m - 1 && i < cal.months.length; i++) off += cal.months[i].days
  return off
}

const clampMonth = (cal: Calendar, m: number) => Math.min(Math.max(1, Math.round(m)), cal.months.length)

/** Accepte une date ou un ancien nombre (= année). */
export function asWorldDate(v: unknown): WorldDate | null {
  if (typeof v === 'number' && Number.isFinite(v)) return { y: Math.round(v) }
  if (v && typeof v === 'object' && typeof (v as WorldDate).y === 'number' && Number.isFinite((v as WorldDate).y)) {
    const w = v as WorldDate
    const out: WorldDate = { y: Math.round(w.y) }
    if (typeof w.m === 'number' && w.m >= 1) {
      out.m = Math.round(w.m)
      if (typeof w.d === 'number' && w.d >= 1) out.d = Math.round(w.d)
    }
    return out
  }
  return null
}

/**
 * Numéro de jour d'une date. Une date imprécise couvre une période :
 * `edge = 'start'` donne son premier jour, `'end'` son dernier.
 */
export function toDay(date: WorldDate, cal: Calendar, edge: 'start' | 'end' = 'start'): number {
  const Y = yearLength(cal)
  const base = date.y * Y
  if (date.m == null) return edge === 'start' ? base : base + Y - 1
  const m = clampMonth(cal, date.m)
  const mStart = base + monthOffset(cal, m)
  const mDays = cal.months[m - 1].days
  if (date.d == null) return edge === 'start' ? mStart : mStart + mDays - 1
  return mStart + Math.min(Math.max(1, date.d), mDays) - 1
}

/** Date complète (année, mois, jour) correspondant à un numéro de jour. */
export function fromDay(day: number, cal: Calendar): Required<WorldDate> {
  const Y = yearLength(cal)
  const y = Math.floor(day / Y)
  let rest = day - y * Y
  let m = 1
  for (const month of cal.months) {
    if (rest < month.days) break
    rest -= month.days
    m++
  }
  return { y, m, d: rest + 1 }
}

export function compareDates(a: WorldDate, b: WorldDate, cal: Calendar): number {
  return toDay(a, cal) - toDay(b, cal)
}

export function eraOf(year: number, cal: Calendar): Era | null {
  let found: Era | null = null
  for (const e of cal.eras) if (e.start <= year) found = e
  return found
}

export function formatYear(y: number, cal: Calendar): string {
  const era = eraOf(y, cal)
  if (cal.yearDisplay === 'era' && era) return `${y - era.start + 1} ${era.abbr || era.name}`
  if (cal.yearDisplay === 'era' && cal.eras.length && y < cal.eras[0].start) {
    // Avant la première ère : on compte à rebours (« 12 av. AC »).
    const first = cal.eras[0]
    return `${first.start - y} av. ${first.abbr || first.name}`
  }
  return String(y)
}

export function formatDate(date: WorldDate | null | undefined, cal: Calendar): string {
  if (!date) return ''
  const year = formatYear(date.y, cal)
  if (date.m == null) return year
  const month = cal.months[clampMonth(cal, date.m) - 1]?.name ?? `Mois ${date.m}`
  if (date.d == null) return `${month} ${year}`
  return `${date.d} ${month} ${year}`
}

export function formatRange(start: WorldDate | null, end: WorldDate | null, cal: Calendar): string {
  if (start && end && toDay(start, cal) !== toDay(end, cal)) return `${formatDate(start, cal)} → ${formatDate(end, cal)}`
  return formatDate(start ?? end, cal)
}

export function weekdayOf(day: number, cal: Calendar): string {
  const n = cal.weekdays.length
  return cal.weekdays[(((day + cal.weekdayOffset) % n) + n) % n]
}

/** Phase de la lune entre 0 (nouvelle lune) et 1 ; 0,5 = pleine lune. */
export function moonPhase(day: number, moon: Moon): number {
  const p = ((day + moon.offset) % moon.cycle) / moon.cycle
  return p < 0 ? p + 1 : p
}

export function moonPhaseName(phase: number): string {
  const names = ['Nouvelle lune', 'Premier croissant', 'Premier quartier', 'Lune gibbeuse croissante', 'Pleine lune', 'Lune gibbeuse décroissante', 'Dernier quartier', 'Dernier croissant']
  return names[Math.round(phase * 8) % 8]
}

/** Âge en années révolues entre une naissance et une date (null si avant la naissance). */
export function ageAt(birth: WorldDate, at: WorldDate, cal: Calendar): number | null {
  const diff = toDay(at, cal, 'start') - toDay(birth, cal, 'start')
  if (diff < 0) return null
  return Math.floor(diff / yearLength(cal))
}

/** La période [start, end] d'une fiche (vie, événement…) contient-elle la date ? */
export function isWithin(at: WorldDate, start: WorldDate | null, end: WorldDate | null, cal: Calendar): boolean {
  const a0 = toDay(at, cal, 'start')
  const a1 = toDay(at, cal, 'end')
  if (start && toDay(start, cal, 'start') > a1) return false
  if (end && toDay(end, cal, 'end') < a0) return false
  return true
}

// ───────────── Champs qui évoluent dans le temps ─────────────

export interface TemporalChange {
  id: string
  from: WorldDate
  value: unknown
}

/** Valeur d'un champ temporel : une valeur initiale puis des changements datés. */
export interface TemporalValue {
  __temporal: true
  initial: unknown
  changes: TemporalChange[]
}

export function isTemporal(v: unknown): v is TemporalValue {
  return !!v && typeof v === 'object' && (v as TemporalValue).__temporal === true
}

/** Valeur à une date ; sans date, la valeur la plus récente. */
export function valueAt(v: unknown, at: WorldDate | null, cal: Calendar): unknown {
  if (!isTemporal(v)) return v
  const changes = [...v.changes].sort((a, b) => compareDates(a.from, b.from, cal))
  if (!at) return changes.length ? changes[changes.length - 1].value : v.initial
  let value = v.initial
  const atDay = toDay(at, cal, 'end')
  for (const c of changes) if (toDay(c.from, cal, 'start') <= atDay) value = c.value
  return value
}

/** Toutes les valeurs prises par un champ (pour l'index des liens et la recherche). */
export function allValues(v: unknown): unknown[] {
  if (!isTemporal(v)) return [v]
  return [v.initial, ...v.changes.map((c) => c.value)]
}
