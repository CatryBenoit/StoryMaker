import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Issue, TimelineData, TimelineEvent, Track } from '@shared/types'
import { formatDate, formatRange, fromDay, toDay, yearLength, type WorldDate } from '@shared/calendar'
import { api, errorMessage } from '../api'
import { typeLook, useWorkspace, ws } from '../state'
import { makeScale, makeTicks, precisionFor, type CollapsedSegment } from '../timelineScale'
import { ui } from './Dialogs'
import { EntityChip, EntityPicker } from './EntityPicker'

const HEADER_W = 220
const LANE_H = 28
const TRACK_PAD = 8
const ERA_H = 22
const RULER_H = 30

interface Item {
  id: string
  name: string
  /** Positions en pixels depuis le jour 0 (avant décalage de la vue). */
  x0: number
  x1: number
  point: boolean
  lane: number
  color: string
  kind: 'event' | 'life' | 'scene'
  ev?: TimelineEvent
}

interface Row {
  track: Track
  items: Item[]
  lanes: number
}

/** Frise chronologique à plusieurs pistes. */
export function Timeline({ focusId }: { focusId?: string }) {
  const state = useWorkspace()
  const cal = state.calendar
  const [data, setData] = useState<TimelineData>({ events: [], lives: [], scenes: [] })
  const [issues, setIssues] = useState<Issue[]>([])
  const [k, setK] = useState(0.05)
  const [offset, setOffset] = useState(0)
  const [width, setWidth] = useState(800)
  const [collapsedEras, setCollapsedEras] = useState<Set<string>>(new Set())
  const [selected, setSelected] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const body = useRef<HTMLDivElement>(null)
  const fitted = useRef(false)
  const drag = useRef<{ x: number; offset: number; moved: boolean } | null>(null)

  const reload = useCallback(() => {
    Promise.all([api.timeline.data(), api.timeline.issues()])
      .then(([d, i]) => {
        setData(d)
        setIssues(i)
      })
      .catch((err) => ui.toast(errorMessage(err), 'error'))
  }, [])

  useEffect(() => reload(), [reload, state.entities, state.relationsVersion, cal])

  useLayoutEffect(() => {
    const el = body.current
    if (!el) return
    const ro = new ResizeObserver(() => setWidth(Math.max(200, el.clientWidth - HEADER_W)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Ères repliables : chaque ère sauf la dernière (qui n'a pas de fin).
  const eraSegments = useMemo(() => {
    const Y = yearLength(cal)
    return cal.eras.map((e, i) => {
      const next = cal.eras[i + 1]
      return { era: e, a: e.start * Y, b: next ? next.start * Y : Infinity }
    })
  }, [cal])

  const collapsed: CollapsedSegment[] = useMemo(
    () => eraSegments.filter((s) => collapsedEras.has(s.era.id) && Number.isFinite(s.b)).map((s) => ({ a: s.a, b: s.b })),
    [eraSegments, collapsedEras]
  )
  const scale = useMemo(() => makeScale(k, collapsed), [k, collapsed])

  // Période d'un événement en jours [début, fin + 1[.
  const span = useCallback(
    (start: WorldDate | null, end: WorldDate | null): [number, number] | null => {
      const s = start ?? end
      const e = end ?? start
      if (!s || !e) return null
      return [toDay(s, cal, 'start'), toDay(e, cal, 'end') + 1]
    },
    [cal]
  )

  const visibleTracks = state.tracks.filter((t) => !t.hidden)
  const trackById = useMemo(() => new Map(state.tracks.map((t) => [t.id, t])), [state.tracks])

  // Répartition des éléments en lignes (« voies ») pour qu'ils ne se chevauchent pas.
  const rows: Row[] = useMemo(() => {
    const placeOf = (ev: TimelineEvent) => {
      const t = ev.trackId ? trackById.get(ev.trackId) : undefined
      return t && t.kind !== 'character' ? t.id : 'world'
    }
    const lifeById = new Map(data.lives.map((l) => [l.id, l]))
    return visibleTracks.map((track) => {
      const raw: Omit<Item, 'lane'>[] = []
      const pushEvent = (ev: TimelineEvent, color: string) => {
        const sp = span(ev.start, ev.end)
        if (!sp) return
        const x0 = scale.X(sp[0])
        const x1 = scale.X(sp[1])
        const point = x1 - x0 < 8 || !ev.end
        raw.push({ id: ev.id, name: ev.name, x0, x1: point ? x0 : x1, point, color, kind: 'event', ev })
      }
      if (track.kind === 'character' && track.entityId) {
        const l = lifeById.get(track.entityId)
        if (l?.birth || l?.death) {
          const s = l.birth ? toDay(l.birth, cal, 'start') : null
          const e = l.death ? toDay(l.death, cal, 'end') + 1 : null
          const x0 = s != null ? scale.X(s) : -1e12
          const x1 = e != null ? scale.X(e) : 1e12
          raw.push({ id: `life:${track.entityId}`, name: 'Vie', x0, x1, point: false, color: track.color, kind: 'life' })
        }
        for (const ev of data.events) {
          if (ev.participants.includes(track.entityId)) pushEvent(ev, trackById.get(placeOf(ev))?.color ?? track.color)
        }
      } else {
        for (const ev of data.events) if (placeOf(ev) === track.id) pushEvent(ev, track.color)
        // Les scènes datées du manuscrit se placent sur la piste de l'intrigue.
        if (track.kind === 'story') {
          for (const sc of data.scenes) {
            const x0 = scale.X(toDay(sc.date, cal, 'start'))
            raw.push({ id: sc.id, name: `🎬 ${sc.title}`, x0, x1: x0, point: true, color: '#9a9cab', kind: 'scene' })
          }
        }
      }
      raw.sort((a, b) => a.x0 - b.x0)
      const laneEnds: number[] = []
      const items: Item[] = raw.map((it) => {
        if (it.kind === 'life') return { ...it, lane: -1 }
        // Un point occupe la place de son libellé.
        const end = Math.max(it.x1, it.x0 + 16 + it.name.length * 7)
        let lane = laneEnds.findIndex((e) => e + 6 <= it.x0)
        if (lane < 0) {
          lane = laneEnds.length
          laneEnds.push(end)
        } else laneEnds[lane] = end
        return { ...it, lane }
      })
      const hasLife = items.some((i) => i.kind === 'life')
      return { track, items, lanes: Math.max(1, laneEnds.length) + (hasLife ? 1 : 0) }
    })
  }, [visibleTracks, data, scale, span, trackById, cal])

  // Cadrage initial sur l'ensemble des données (ou sur la fiche demandée).
  const fitAll = useCallback(
    (onlyId?: string) => {
      const days: number[] = []
      for (const ev of data.events) {
        if (onlyId && ev.id !== onlyId && !ev.participants.includes(onlyId)) continue
        const sp = span(ev.start, ev.end)
        if (sp) days.push(...sp)
      }
      for (const l of data.lives) {
        if (onlyId && l.id !== onlyId) continue
        if (l.birth) days.push(toDay(l.birth, cal, 'start'))
        if (l.death) days.push(toDay(l.death, cal, 'end'))
      }
      if (!onlyId && state.currentDate) days.push(toDay(state.currentDate, cal))
      const Y = yearLength(cal)
      let lo = days.length ? Math.min(...days) : 0
      let hi = days.length ? Math.max(...days) : 100 * Y
      if (hi - lo < Y) {
        lo -= Y
        hi += Y
      }
      const pad = (hi - lo) * 0.08
      const plain = makeScale(1, collapsed)
      const spanPx = plain.X(hi + pad) - plain.X(lo - pad)
      const nk = Math.min(60, Math.max(1e-6, width / Math.max(1, spanPx)))
      const s = makeScale(nk, collapsed)
      setK(nk)
      setOffset(s.X(lo - pad))
    },
    [data, span, cal, width, collapsed, state.currentDate]
  )

  useEffect(() => {
    if (fitted.current || (!data.events.length && !data.lives.length) || width <= 200) return
    fitted.current = true
    fitAll(focusId)
    if (focusId) setSelected(focusId)
  }, [data, width, fitAll, focusId])

  const zoomAt = (factor: number, screenX = width / 2) => {
    const day = scale.inv(offset + screenX)
    const nk = Math.min(200, Math.max(1e-7, k * factor))
    const s = makeScale(nk, collapsed)
    setK(nk)
    setOffset(s.X(day) - screenX)
  }

  const zoomTo = (daysVisible: number) => {
    const center = scale.inv(offset + width / 2)
    const nk = width / daysVisible
    const s = makeScale(nk, collapsed)
    setK(nk)
    setOffset(s.X(center) - width / 2)
  }

  const dateAt = (screenX: number): WorldDate => {
    const d = fromDay(Math.floor(scale.inv(offset + screenX)), cal)
    const p = precisionFor(scale, cal)
    return p === 'day' ? d : p === 'month' ? { y: d.y, m: d.m } : { y: d.y }
  }

  const onWheel = (e: React.WheelEvent) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault()
      const rect = body.current!.getBoundingClientRect()
      zoomAt(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.clientX - rect.left - HEADER_W)
    } else if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
      setOffset((o) => o + (e.shiftKey ? e.deltaY : e.deltaX))
    }
  }

  useEffect(() => {
    const move = (e: MouseEvent) => {
      const d = drag.current
      if (!d) return
      if (Math.abs(e.clientX - d.x) > 3) d.moved = true
      setOffset(d.offset - (e.clientX - d.x))
    }
    const up = () => (drag.current = null)
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
    return () => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
    }
  }, [])

  const ticks = useMemo(() => makeTicks(scale, offset, offset + width, cal), [scale, offset, width, cal])
  const cursorX = state.currentDate ? scale.X(toDay(state.currentDate, cal, 'start')) - offset : null

  const createEventAt = async (track: Track, screenX: number) => {
    const date = dateAt(screenX)
    const name = await ui.prompt(`Nouvel événement — ${formatDate(date, cal)}`, '', 'Nom de l’événement')
    if (!name) return
    try {
      const e = await api.entities.create('event', name)
      const fields: Record<string, unknown> = { start: date }
      if (track.kind === 'story' || track.kind === 'custom') fields.track = track.id
      if (track.kind === 'character' && track.entityId) fields.participants = [track.entityId]
      const saved = await api.entities.update(e.id, { fields })
      ws.upsertEntity(saved)
      setSelected(saved.id)
    } catch (err) {
      ui.toast(errorMessage(err), 'error')
    }
  }

  const saveTrack = async (t: Track) => {
    await api.timeline.saveTrack(t)
    await ws.reloadTracks()
  }

  const moveTrack = async (i: number, dir: -1 | 1) => {
    const list = [...visibleTracks]
    const j = i + dir
    if (j < 0 || j >= list.length) return
    ;[list[i], list[j]] = [list[j], list[i]]
    await Promise.all(list.map((t, idx) => api.timeline.saveTrack({ ...t, sort: idx })))
    await ws.reloadTracks()
  }

  const selectedEvent = data.events.find((e) => e.id === selected)
  const hiddenTracks = state.tracks.filter((t) => t.hidden)

  return (
    <div className="timeline">
      <div className="graph-toolbar">
        <div className="row space">
          <h2>⏳ Frise chronologique</h2>
          <div className="row gap">
            {issues.length > 0 && (
              <button className="btn small issues-btn" onClick={() => ws.show({ kind: 'issues' })}>
                ⚠ {issues.length} incohérence{issues.length > 1 ? 's' : ''}
              </button>
            )}
            <button className="btn small" onClick={() => setAdding((a) => !a)}>
              + Piste
            </button>
          </div>
        </div>
        <div className="row gap wrap">
          <button className="btn small" onClick={() => zoomAt(1 / 1.5)} title="Dézoomer">
            −
          </button>
          <button className="btn small" onClick={() => zoomAt(1.5)} title="Zoomer">
            +
          </button>
          <button className="btn small" onClick={() => fitAll()}>
            Tout voir
          </button>
          {[
            ['Millénaire', 1000],
            ['Siècle', 100],
            ['Décennie', 10],
            ['Année', 1]
          ].map(([label, years]) => (
            <button key={label} className="btn small ghost" onClick={() => zoomTo((years as number) * yearLength(cal))}>
              {label}
            </button>
          ))}
          <button className="btn small ghost" onClick={() => zoomTo(cal.months[0]?.days ?? 30)}>
            Mois
          </button>
          <span className="tool-sep" />
          {state.currentDate ? (
            <span className="current-date">
              📍 {formatDate(state.currentDate, cal)}
              <button className="chip-x" title="Effacer la date" onClick={() => ws.setCurrentDate(null)}>
                ×
              </button>
            </span>
          ) : (
            <span className="muted small">Clique sur la règle pour choisir une date : les fiches afficheront leur état à ce moment.</span>
          )}
        </div>
        {adding && <AddTrack onDone={() => setAdding(false)} />}
      </div>

      <div ref={body} className="timeline-body" onWheel={onWheel}>
        {/* Règle : ères et graduations */}
        <div className="tl-row tl-ruler">
          <div className="tl-head tl-ruler-head">
            <span className="muted small">Ctrl + molette : zoom · glisser : défiler · double-clic : nouvel événement</span>
          </div>
          <div
            className="tl-lane-area"
            style={{ height: (cal.eras.length ? ERA_H : 0) + RULER_H }}
            onMouseDown={(e) => (drag.current = { x: e.clientX, offset, moved: false })}
            onClick={(e) => {
              if (drag.current?.moved) return
              const rect = e.currentTarget.getBoundingClientRect()
              ws.setCurrentDate(dateAt(e.clientX - rect.left))
            }}
          >
            {eraSegments.map((s) => {
              const x0 = scale.X(s.a) - offset
              const x1 = Number.isFinite(s.b) ? scale.X(s.b) - offset : width + 10
              if (x1 < 0 || x0 > width) return null
              const isCollapsed = collapsedEras.has(s.era.id)
              return (
                <div
                  key={s.era.id}
                  className={`tl-era ${isCollapsed ? 'collapsed' : ''}`}
                  style={{ left: Math.max(x0, -2), width: Math.max(4, Math.min(x1, width + 2) - Math.max(x0, -2)), background: `${s.era.color}44`, borderColor: s.era.color }}
                  title={Number.isFinite(s.b) ? `${s.era.name} — clic pour ${isCollapsed ? 'déplier' : 'replier'}` : s.era.name}
                  onClick={(e) => {
                    e.stopPropagation()
                    if (!Number.isFinite(s.b)) return
                    setCollapsedEras((c) => {
                      const n = new Set(c)
                      if (n.has(s.era.id)) n.delete(s.era.id)
                      else n.add(s.era.id)
                      return n
                    })
                  }}
                >
                  {!isCollapsed && <span>{s.era.name}</span>}
                </div>
              )
            })}
            {ticks.map((t, i) => (
              <div key={i} className={`tl-tick ${t.major ? 'major' : ''}`} style={{ left: t.x - offset, top: cal.eras.length ? ERA_H : 0 }}>
                <span>{t.label}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="tl-rows">
          {/* Lignes verticales des graduations et curseur de date */}
          <div className="tl-grid" style={{ left: HEADER_W }}>
            {ticks.map((t, i) => (
              <div key={i} className={`tl-gridline ${t.major ? 'major' : ''}`} style={{ left: t.x - offset }} />
            ))}
            {cursorX != null && cursorX >= 0 && cursorX <= width && <div className="tl-cursor" style={{ left: cursorX }} />}
          </div>

          {rows.map((row, ri) => (
            <div key={row.track.id} className="tl-row">
              <TrackHeader
                track={row.track}
                onMove={(dir) => moveTrack(ri, dir)}
                onSave={saveTrack}
                first={ri === 0}
                last={ri === rows.length - 1}
              />
              <div
                className="tl-lane-area"
                style={{ height: row.lanes * LANE_H + TRACK_PAD * 2 }}
                onMouseDown={(e) => {
                  if ((e.target as HTMLElement).closest('.tl-item')) return
                  drag.current = { x: e.clientX, offset, moved: false }
                }}
                onClick={(e) => {
                  if (!drag.current?.moved && !(e.target as HTMLElement).closest('.tl-item')) setSelected(null)
                }}
                onDoubleClick={(e) => {
                  if ((e.target as HTMLElement).closest('.tl-item')) return
                  const rect = e.currentTarget.getBoundingClientRect()
                  createEventAt(row.track, e.clientX - rect.left)
                }}
              >
                {row.items.map((it) => {
                  const left = it.x0 - offset
                  const right = it.x1 - offset
                  if (right < -400 || left > width + 20) return null
                  const hasLife = row.items.some((x) => x.kind === 'life')
                  const top = TRACK_PAD + (it.kind === 'life' ? 0 : (it.lane + (hasLife ? 1 : 0)) * LANE_H)
                  if (it.kind === 'life') {
                    const l = Math.max(left, -10)
                    const r = Math.min(right, width + 10)
                    return (
                      <div key={it.id} className="tl-life" style={{ left: l, width: Math.max(2, r - l), top: top + 6, background: `${it.color}33`, borderColor: it.color }}>
                        <span>Vie</span>
                      </div>
                    )
                  }
                  const look = it.color
                  const barW = Math.max(6, right - left)
                  const narrow = !it.point && barW < it.name.length * 7 + 18
                  return (
                    <div
                      key={it.id}
                      className={`tl-item ${it.point ? 'point' : narrow ? 'bar narrow' : 'bar'} ${selected === it.id ? 'selected' : ''} ${issues.some((i) => i.entityIds.includes(it.id) || i.storyIds?.includes(it.id)) ? 'has-issue' : ''} ${it.kind === 'scene' ? 'scene' : ''}`}
                      style={
                        it.point
                          ? { left: left - 6, top: top + 2, ['--c' as string]: look }
                          : narrow
                            ? { left, top: top + 2, ['--c' as string]: look }
                            : { left, width: barW, top: top + 2, ['--c' as string]: look }
                      }
                      title={`${it.name} — ${it.ev ? formatRange(it.ev.start, it.ev.end, cal) : ''}`}
                      onClick={(e) => {
                        e.stopPropagation()
                        setSelected(it.id)
                      }}
                      onDoubleClick={(e) => {
                        e.stopPropagation()
                        if (it.kind === 'scene') ws.openStory(it.id)
                        else ws.openEntity(it.id)
                      }}
                    >
                      {it.point && <span className="tl-diamond" />}
                      {narrow && <span className="tl-bar" style={{ width: barW }} />}
                      <span className="tl-label">{it.name}</span>
                    </div>
                  )
                })}
              </div>
            </div>
          ))}

          {hiddenTracks.length > 0 && (
            <div className="tl-hidden">
              Pistes masquées :{' '}
              {hiddenTracks.map((t) => (
                <button key={t.id} className="chip" onClick={() => saveTrack({ ...t, hidden: false })}>
                  👁 {t.name}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {selectedEvent && (
        <div className="tl-details">
          <div className="row space">
            <div>
              <b>{selectedEvent.name}</b>
              <span className="muted"> — {formatRange(selectedEvent.start, selectedEvent.end, cal) || 'sans date'}</span>
            </div>
            <div className="row gap">
              <button className="btn small" onClick={() => selectedEvent.start && ws.setCurrentDate(selectedEvent.start)}>
                📍 Aller à cette date
              </button>
              <button className="btn small primary" onClick={() => ws.openEntity(selectedEvent.id)}>
                Ouvrir la fiche
              </button>
              <button className="chip-x" onClick={() => setSelected(null)}>
                ×
              </button>
            </div>
          </div>
          <div className="chips">
            {selectedEvent.locationId && <EntityChip id={selectedEvent.locationId} />}
            {selectedEvent.participants.map((p) => (
              <EntityChip key={p} id={p} />
            ))}
          </div>
          {issues
            .filter((i) => i.entityIds.includes(selectedEvent.id))
            .map((i) => (
              <div key={i.id} className={`issue-line ${i.severity}`}>
                ⚠ {i.message}
              </div>
            ))}
        </div>
      )}
    </div>
  )
}

function TrackHeader({
  track,
  onMove,
  onSave,
  first,
  last
}: {
  track: Track
  onMove: (dir: -1 | 1) => void
  onSave: (t: Track) => void
  first: boolean
  last: boolean
}) {
  const state = useWorkspace()
  const entity = track.entityId ? state.entityById.get(track.entityId) : undefined
  const name = track.kind === 'character' ? (entity?.name ?? track.name) : track.name
  return (
    <div className="tl-head">
      <span className="tl-swatch" style={{ background: track.color }} />
      <span className="tl-name" title={name}>
        {track.kind === 'character' ? `${typeLook(state, entity?.typeId ?? null).icon} ` : ''}
        {name}
      </span>
      <span className="tl-head-actions">
        <input type="color" value={track.color} title="Couleur" onChange={(e) => onSave({ ...track, color: e.target.value })} />
        <button className="tool" disabled={first} onClick={() => onMove(-1)} title="Monter">
          ▲
        </button>
        <button className="tool" disabled={last} onClick={() => onMove(1)} title="Descendre">
          ▼
        </button>
        {track.kind !== 'character' && (
          <button
            className="tool"
            title="Renommer"
            onClick={async () => {
              const n = await ui.prompt('Nom de la piste', track.name)
              if (n) onSave({ ...track, name: n })
            }}
          >
            ✎
          </button>
        )}
        <button className="tool" title="Masquer" onClick={() => onSave({ ...track, hidden: true })}>
          👁
        </button>
        {track.kind !== 'world' && track.kind !== 'story' && (
          <button
            className="tool"
            title="Supprimer la piste"
            onClick={async () => {
              const ok = await ui.confirm(
                `Supprimer la piste « ${name} » ?`,
                track.kind === 'character' ? 'Le personnage et ses événements ne sont pas supprimés.' : 'Ses événements seront déplacés sur « Histoire du monde ».',
                'Supprimer',
                true
              )
              if (!ok) return
              await api.timeline.removeTrack(track.id)
              await ws.reloadTracks()
              await ws.reloadEntities()
            }}
          >
            ×
          </button>
        )}
      </span>
    </div>
  )
}

function AddTrack({ onDone }: { onDone: () => void }) {
  const state = useWorkspace()
  const existing = new Set(state.tracks.filter((t) => t.entityId).map((t) => t.entityId))
  const add = async (t: Omit<Track, 'id' | 'sort' | 'hidden'>) => {
    try {
      await api.timeline.saveTrack({ ...t, id: '', sort: 0, hidden: false })
      await ws.reloadTracks()
      onDone()
    } catch (err) {
      ui.toast(errorMessage(err), 'error')
    }
  }
  return (
    <div className="add-track row gap wrap">
      <button
        className="btn small"
        onClick={async () => {
          const name = await ui.prompt('Nouvelle piste', '', 'Ex. : Guerre des Ombres, Tome 2…')
          if (name) add({ name, color: '#b8a1d9', kind: 'custom', entityId: null })
        }}
      >
        Piste personnalisée…
      </button>
      <span className="muted small">ou suivre un personnage :</span>
      <EntityPicker
        typeId="character"
        exclude={[...existing].filter((x): x is string => !!x)}
        placeholder="Choisir un personnage…"
        onPick={(id) => add({ name: state.entityById.get(id)?.name ?? 'Personnage', color: typeLook(state, 'character').color, kind: 'character', entityId: id })}
      />
      <button className="link-btn small" onClick={onDone}>
        annuler
      </button>
    </div>
  )
}
