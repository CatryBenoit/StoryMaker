import { useEffect, useState } from 'react'
import { asWorldDate, formatDate, toDay, weekdayOf, type WorldDate } from '@shared/calendar'
import { useWorkspace } from '../state'

/**
 * Saisie d'une date du monde : année obligatoire, mois et jour facultatifs
 * (« an 250 », « Givre 250 » ou « 12 Givre 250 »).
 */
export function DateInput({
  value,
  onChange,
  compact = false
}: {
  value: unknown
  onChange: (d: WorldDate | null) => void
  compact?: boolean
}) {
  const { calendar } = useWorkspace()
  const date = asWorldDate(value)
  // L'année est gardée en texte pendant la frappe (pour accepter « - » avant un nombre négatif).
  const [yearText, setYearText] = useState(date ? String(date.y) : '')
  useEffect(() => setYearText(date ? String(date.y) : ''), [date?.y])

  const emit = (patch: Partial<WorldDate>, yearOverride?: string) => {
    const yRaw = yearOverride ?? yearText
    const y = Number(yRaw)
    if (yRaw.trim() === '' || !Number.isFinite(y)) {
      onChange(null)
      return
    }
    const next: WorldDate = { y: Math.round(y) }
    const m = 'm' in patch ? patch.m : date?.m
    const d = 'd' in patch ? patch.d : date?.d
    if (m) {
      next.m = m
      if (d) next.d = Math.min(d, calendar.months[m - 1]?.days ?? d)
    }
    onChange(next)
  }

  const month = date?.m ? calendar.months[date.m - 1] : undefined
  const full = date?.m && date?.d ? `${weekdayOf(toDay(date, calendar), calendar)} ${formatDate(date, calendar)}` : date ? formatDate(date, calendar) : ''

  return (
    <div className={`date-input-wrap ${compact ? 'compact' : ''}`}>
      <div className="date-input">
        <input
          className="input small date-day"
          type="number"
          min={1}
          max={month?.days}
          placeholder="Jour"
          disabled={!date?.m}
          value={date?.d ?? ''}
          onChange={(e) => emit({ d: e.target.value === '' ? undefined : Math.max(1, Number(e.target.value)) })}
        />
        <select
          className="input small date-month"
          value={date?.m ?? ''}
          disabled={!date}
          onChange={(e) => emit({ m: e.target.value ? Number(e.target.value) : undefined, d: e.target.value ? date?.d : undefined })}
        >
          <option value="">— mois —</option>
          {calendar.months.map((m, i) => (
            <option key={i} value={i + 1}>
              {m.name}
            </option>
          ))}
        </select>
        <input
          className="input small date-year"
          type="text"
          inputMode="numeric"
          placeholder="Année"
          value={yearText}
          onChange={(e) => {
            const t = e.target.value.replace(/[^\d-]/g, '')
            setYearText(t)
            if (t === '' || /^-?\d+$/.test(t)) emit({}, t)
          }}
        />
      </div>
      {!compact && full && <span className="date-hint">{full}</span>}
    </div>
  )
}
