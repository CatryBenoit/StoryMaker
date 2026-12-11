import { useEffect, useMemo, useState } from 'react'
import type { TimelineEvent } from '@shared/types'
import {
  formatYear,
  moonPhase,
  moonPhaseName,
  normalizeCalendar,
  toDay,
  weekdayOf,
  yearLength,
  type Calendar
} from '@shared/calendar'
import { api, errorMessage } from '../api'
import { useWorkspace, ws } from '../state'
import { ui } from './Dialogs'

/** Lune dessinée selon sa phase (0 = nouvelle, 0,5 = pleine), dans sa couleur. */
export function MoonGlyph({ phase, color, size = 12 }: { phase: number; color: string; size?: number }) {
  const r = 5
  const c = 6
  const lit = (1 - Math.cos(2 * Math.PI * phase)) / 2
  const waxing = phase < 0.5
  const rx = r * Math.abs(1 - 2 * lit)
  const outer = waxing ? 1 : 0
  const inner = lit > 0.5 === waxing ? 1 : 0
  return (
    <svg width={size} height={size} viewBox="0 0 12 12">
      <circle cx={c} cy={c} r={r} fill="#2c2f3a" stroke={color} strokeOpacity={0.5} strokeWidth={0.8} />
      {lit > 0.02 && (
        <path d={`M${c},${c - r} A${r},${r} 0 0 ${outer} ${c},${c + r} A${rx},${r} 0 0 ${inner} ${c},${c - r}`} fill={color} />
      )}
    </svg>
  )
}

/** Réglage du calendrier du monde (mois, semaine, lunes, ères) avec un aperçu mensuel. */
export function CalendarEditor() {
  const state = useWorkspace()
  const [draft, setDraft] = useState<Calendar>(() => structuredClone(state.calendar))
  const [dirty, setDirty] = useState(false)
  const [preview, setPreview] = useState({ y: state.currentDate?.y ?? 0, m: state.currentDate?.m ?? 1 })
  const [events, setEvents] = useState<TimelineEvent[]>([])

  useEffect(() => {
    api.timeline.data().then((d) => setEvents(d.events))
  }, [state.entities])

  const edit = (patch: Partial<Calendar>) => {
    setDraft((d) => ({ ...d, ...patch }))
    setDirty(true)
  }

  const save = async () => {
    try {
      const saved = await api.calendar.save(draft)
      ws.setCalendar(saved)
      setDraft(structuredClone(saved))
      setDirty(false)
      ui.toast('Calendrier enregistré')
    } catch (err) {
      ui.toast(errorMessage(err), 'error')
    }
  }

  const cal = useMemo(() => normalizeCalendar(draft), [draft])
  const listEdit = <T,>(list: T[], i: number, patch: Partial<T>) => list.map((x, j) => (j === i ? { ...x, ...patch } : x))

  return (
    <div className="calendar-editor">
      <div className="calendar-form">
        <div className="row space">
          <h1>📆 Calendrier du monde</h1>
          <button className="btn primary" disabled={!dirty} onClick={save}>
            Enregistrer
          </button>
        </div>
        <p className="muted small">
          Les dates sont enregistrées en année / mois / jour : changer la durée d'un mois ne déplace pas les dates déjà saisies. Une année dure{' '}
          <b>{yearLength(cal)} jours</b>.
        </p>

        <section className="cal-section">
          <h3 className="section-title">Mois</h3>
          {draft.months.map((m, i) => (
            <div key={i} className="row gap cal-row">
              <span className="muted small cal-index">{i + 1}</span>
              <input className="input small grow" value={m.name} onChange={(e) => edit({ months: listEdit(draft.months, i, { name: e.target.value }) })} />
              <input
                className="input small cal-num"
                type="number"
                min={1}
                value={m.days}
                onChange={(e) => edit({ months: listEdit(draft.months, i, { days: Number(e.target.value) }) })}
              />
              <span className="muted small">jours</span>
              <button className="chip-x" disabled={draft.months.length <= 1} onClick={() => edit({ months: draft.months.filter((_, j) => j !== i) })}>
                ×
              </button>
            </div>
          ))}
          <button className="btn small" onClick={() => edit({ months: [...draft.months, { name: `Mois ${draft.months.length + 1}`, days: 30 }] })}>
            + Mois
          </button>
        </section>

        <section className="cal-section">
          <h3 className="section-title">Semaine</h3>
          <label className="field">
            <span className="field-label">Jours de la semaine (séparés par des virgules)</span>
            <input
              className="input"
              defaultValue={draft.weekdays.join(', ')}
              onBlur={(e) =>
                edit({
                  weekdays: e.target.value
                    .split(',')
                    .map((x) => x.trim())
                    .filter(Boolean)
                })
              }
            />
          </label>
          <label className="field">
            <span className="field-label">Le 1er jour du 1er mois de l'an 0 est un</span>
            <select className="input small" value={draft.weekdayOffset} onChange={(e) => edit({ weekdayOffset: Number(e.target.value) })}>
              {cal.weekdays.map((w, i) => (
                <option key={i} value={i}>
                  {w}
                </option>
              ))}
            </select>
          </label>
        </section>

        <section className="cal-section">
          <h3 className="section-title">Lunes</h3>
          {draft.moons.map((m, i) => (
            <div key={m.id} className="row gap cal-row wrap">
              <input type="color" value={m.color} onChange={(e) => edit({ moons: listEdit(draft.moons, i, { color: e.target.value }) })} />
              <input className="input small grow" value={m.name} onChange={(e) => edit({ moons: listEdit(draft.moons, i, { name: e.target.value }) })} />
              <span className="muted small">cycle</span>
              <input
                className="input small cal-num"
                type="number"
                step="0.01"
                min={1}
                value={m.cycle}
                onChange={(e) => edit({ moons: listEdit(draft.moons, i, { cycle: Number(e.target.value) }) })}
              />
              <span className="muted small">jours · décalage</span>
              <input
                className="input small cal-num"
                type="number"
                value={m.offset}
                onChange={(e) => edit({ moons: listEdit(draft.moons, i, { offset: Number(e.target.value) }) })}
              />
              <button className="chip-x" onClick={() => edit({ moons: draft.moons.filter((_, j) => j !== i) })}>
                ×
              </button>
            </div>
          ))}
          <button
            className="btn small"
            onClick={() => edit({ moons: [...draft.moons, { id: crypto.randomUUID(), name: 'Nouvelle lune', cycle: 30, offset: 0, color: '#b8a1d9' }] })}
          >
            + Lune
          </button>
        </section>

        <section className="cal-section">
          <h3 className="section-title">Ères</h3>
          <p className="muted small">Une ère commence à l'année indiquée et dure jusqu'au début de la suivante.</p>
          {draft.eras.map((e, i) => (
            <div key={e.id} className="row gap cal-row wrap">
              <input type="color" value={e.color} onChange={(ev) => edit({ eras: listEdit(draft.eras, i, { color: ev.target.value }) })} />
              <input className="input small grow" placeholder="Nom" value={e.name} onChange={(ev) => edit({ eras: listEdit(draft.eras, i, { name: ev.target.value }) })} />
              <input className="input small cal-abbr" placeholder="Abrév." value={e.abbr} onChange={(ev) => edit({ eras: listEdit(draft.eras, i, { abbr: ev.target.value }) })} />
              <span className="muted small">dès l'an</span>
              <input
                className="input small cal-num"
                type="number"
                value={e.start}
                onChange={(ev) => edit({ eras: listEdit(draft.eras, i, { start: Number(ev.target.value) }) })}
              />
              <button className="chip-x" onClick={() => edit({ eras: draft.eras.filter((_, j) => j !== i) })}>
                ×
              </button>
            </div>
          ))}
          <button
            className="btn small"
            onClick={() =>
              edit({
                eras: [
                  ...draft.eras,
                  { id: crypto.randomUUID(), name: 'Nouvelle ère', abbr: '', start: (draft.eras.at(-1)?.start ?? 0) + 100, color: '#6d9dc5' }
                ]
              })
            }
          >
            + Ère
          </button>
          <label className="field cal-display">
            <span className="field-label">Affichage des années</span>
            <select className="input small" value={draft.yearDisplay} onChange={(e) => edit({ yearDisplay: e.target.value as Calendar['yearDisplay'] })}>
              <option value="absolute">Année absolue (250)</option>
              <option value="era">Année dans l'ère (51 AR)</option>
            </select>
          </label>
        </section>
      </div>

      <MonthPreview cal={cal} year={preview.y} month={preview.m} events={events} onChange={setPreview} />
    </div>
  )
}

function MonthPreview({
  cal,
  year,
  month,
  events,
  onChange
}: {
  cal: Calendar
  year: number
  month: number
  events: TimelineEvent[]
  onChange: (p: { y: number; m: number }) => void
}) {
  const m = Math.min(month, cal.months.length)
  const info = cal.months[m - 1]
  const first = toDay({ y: year, m, d: 1 }, cal)
  const n = cal.weekdays.length
  const lead = (((first + cal.weekdayOffset) % n) + n) % n
  const step = (dir: number) => {
    let nm = m + dir
    let ny = year
    if (nm < 1) {
      nm = cal.months.length
      ny--
    } else if (nm > cal.months.length) {
      nm = 1
      ny++
    }
    onChange({ y: ny, m: nm })
  }
  const eventsOn = (day: number) =>
    events.filter((e) => {
      const s = e.start ?? e.end
      const en = e.end ?? e.start
      if (!s || !en || s.d == null) return false
      return toDay(s, cal, 'start') <= day && toDay(en, cal, 'end') >= day
    })

  return (
    <aside className="month-preview">
      <div className="row space">
        <button className="btn small" onClick={() => step(-1)}>
          ◀
        </button>
        <div className="month-title">
          {info?.name} {formatYear(year, cal)}
        </div>
        <button className="btn small" onClick={() => step(1)}>
          ▶
        </button>
      </div>
      <div className="row gap month-year">
        <span className="muted small">Année</span>
        <input className="input small cal-num" type="number" value={year} onChange={(e) => onChange({ y: Number(e.target.value), m })} />
      </div>
      <div className="month-grid" style={{ gridTemplateColumns: `repeat(${n}, 1fr)` }}>
        {cal.weekdays.map((w) => (
          <div key={w} className="month-head">
            {w.slice(0, 3)}
          </div>
        ))}
        {Array.from({ length: lead }, (_, i) => (
          <div key={`pad${i}`} />
        ))}
        {Array.from({ length: info?.days ?? 0 }, (_, i) => {
          const day = first + i
          const evs = eventsOn(day)
          return (
            <div key={i} className={`month-cell ${evs.length ? 'has-events' : ''}`} title={`${weekdayOf(day, cal)} ${i + 1} ${info.name}`}>
              <span className="month-num">{i + 1}</span>
              <span className="month-moons">
                {cal.moons.map((mo) => {
                  const ph = moonPhase(day, mo)
                  return (
                    <span key={mo.id} title={`${mo.name} : ${moonPhaseName(ph)}`}>
                      <MoonGlyph phase={ph} color={mo.color} />
                    </span>
                  )
                })}
              </span>
              {evs.slice(0, 2).map((e) => (
                <button key={e.id} className="month-event" onClick={() => ws.openEntity(e.id)}>
                  {e.name}
                </button>
              ))}
            </div>
          )
        })}
      </div>
      <p className="muted small">Aperçu avec les réglages en cours (même non enregistrés). Les événements datés au jour près apparaissent ici.</p>
    </aside>
  )
}
