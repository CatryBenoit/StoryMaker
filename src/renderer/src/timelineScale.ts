import { formatYear, fromDay, toDay, yearLength, type Calendar } from '@shared/calendar'

// Échelle de la frise : convertit un numéro de jour en position horizontale.
// Les ères « repliées » occupent une largeur fixe, quelle que soit leur durée.

export const COLLAPSED_W = 28

export interface CollapsedSegment {
  /** Premier jour (inclus) et dernier jour + 1 (exclu). */
  a: number
  b: number
}

export interface Scale {
  /** Pixels par jour hors ères repliées. */
  k: number
  /** Position (en pixels, origine au jour 0) d'un instant exprimé en jours. */
  X: (day: number) => number
  /** Instant (en jours, non arrondi) à une position donnée. */
  inv: (x: number) => number
  collapsed: CollapsedSegment[]
}

const clamp = (t: number, a: number, b: number) => Math.min(Math.max(t, a), b)

export function makeScale(k: number, collapsed: CollapsedSegment[]): Scale {
  const coef = collapsed.filter((s) => s.b > s.a).map((s) => ({ ...s, c: COLLAPSED_W / (s.b - s.a) - k }))
  const X = (day: number) => {
    let x = k * day
    for (const s of coef) x += (clamp(day, s.a, s.b) - clamp(0, s.a, s.b)) * s.c
    return x
  }
  const inv = (x: number) => {
    // X est strictement croissante : recherche par dichotomie.
    let lo = -1e10
    let hi = 1e10
    for (let i = 0; i < 90; i++) {
      const mid = (lo + hi) / 2
      if (X(mid) < x) lo = mid
      else hi = mid
    }
    return (lo + hi) / 2
  }
  return { k, X, inv, collapsed }
}

export type Precision = 'year' | 'month' | 'day'

export interface Tick {
  x: number
  label: string
  major: boolean
}

const YEAR_STEPS = [1, 2, 5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 25000, 50000, 100000, 250000, 1000000]

/** Précision des dates selon le zoom (pour un clic sur la frise). */
export function precisionFor(scale: Scale, cal: Calendar): Precision {
  if (scale.k >= 16) return 'day'
  if (scale.k * yearLength(cal) >= 500) return 'month'
  return 'year'
}

/** Graduations visibles entre les positions `left` et `right`. */
export function makeTicks(scale: Scale, left: number, right: number, cal: Calendar): Tick[] {
  const Y = yearLength(cal)
  const d0 = Math.floor(scale.inv(left))
  const d1 = Math.ceil(scale.inv(right))
  const inCollapsed = (day: number) => scale.collapsed.find((s) => day > s.a && day < s.b)
  const out: Tick[] = []
  const precision = precisionFor(scale, cal)

  if (precision === 'day') {
    const every = scale.k >= 30 ? 1 : 5
    for (let day = d0; day <= d1 && out.length < 800; day++) {
      if (inCollapsed(day)) continue
      const d = fromDay(day, cal)
      if (d.d === 1) out.push({ x: scale.X(day), label: `${cal.months[d.m - 1].name} ${formatYear(d.y, cal)}`, major: true })
      else if ((d.d - 1) % every === 0) out.push({ x: scale.X(day), label: String(d.d), major: false })
    }
    return out
  }

  if (precision === 'month') {
    const y0 = fromDay(d0, cal).y
    const y1 = fromDay(d1, cal).y
    for (let y = y0; y <= y1 && out.length < 800; y++) {
      for (let m = 1; m <= cal.months.length; m++) {
        const day = toDay({ y, m }, cal)
        if (day < d0 - 400 || day > d1 || inCollapsed(day)) continue
        out.push({ x: scale.X(day), label: m === 1 ? `${cal.months[0].name} ${formatYear(y, cal)}` : cal.months[m - 1].name, major: m === 1 })
      }
    }
    return out
  }

  const pxYear = scale.k * Y
  const step = YEAR_STEPS.find((s) => s * pxYear >= 70) ?? YEAR_STEPS[YEAR_STEPS.length - 1]
  let y = Math.floor(fromDay(d0, cal).y / step) * step
  const yEnd = fromDay(d1, cal).y
  for (let guard = 0; y <= yEnd && guard < 2000; guard++) {
    const day = y * Y
    const seg = inCollapsed(day)
    if (seg) {
      // On saute directement à la fin de l'ère repliée.
      y = Math.ceil(seg.b / Y / step) * step
      continue
    }
    out.push({ x: scale.X(day), label: formatYear(y, cal), major: y % (step * 5) === 0 })
    y += step
  }
  return out
}
