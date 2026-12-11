import type { Entity, EntityType } from '@shared/types'
import { ageAt, asWorldDate, formatDate, isTemporal, isWithin, toDay, valueAt, yearLength } from '@shared/calendar'
import { useWorkspace, ws } from '../state'
import { DateInput } from './DateInput'
import { EntityChip } from './EntityPicker'

/**
 * Bandeau « à cette date » : âge, vie et valeurs des champs qui évoluent dans le temps,
 * pour la date choisie sur la frise.
 */
export function StateAtDate({ entity, type }: { entity: Entity; type: EntityType | undefined }) {
  const { calendar: cal, currentDate } = useWorkspace()
  const birth = asWorldDate(entity.fields.birth)
  const death = asWorldDate(entity.fields.death)
  const temporal = (type?.fields ?? []).filter((f) => f.temporal && isTemporal(entity.fields[f.key]))
  if (!birth && !death && !temporal.length) return null

  let life: string | null = null
  if (currentDate && (birth || death)) {
    if (birth && toDay(currentDate, cal, 'end') < toDay(birth, cal, 'start')) {
      const years = Math.ceil((toDay(birth, cal) - toDay(currentDate, cal)) / yearLength(cal))
      life = `pas encore né(e) — naît dans ${years} an${years > 1 ? 's' : ''}`
    } else if (death && toDay(currentDate, cal, 'start') > toDay(death, cal, 'end')) {
      const years = Math.floor((toDay(currentDate, cal) - toDay(death, cal)) / yearLength(cal))
      life = years >= 1 ? `mort(e) depuis ${years} an${years > 1 ? 's' : ''}` : 'mort(e) récemment'
    } else if (birth && isWithin(currentDate, birth, death, cal)) {
      const age = ageAt(birth, currentDate, cal)
      life = age != null ? `${age} an${age > 1 ? 's' : ''}` : null
    }
  }

  return (
    <div className="state-at-date">
      <span className="state-label">📍 À la date</span>
      <DateInput compact value={currentDate} onChange={(d) => ws.setCurrentDate(d)} />
      {currentDate ? (
        <>
          {life && <span className="state-chip">{life}</span>}
          {temporal.map((f) => {
            const v = valueAt(entity.fields[f.key], currentDate, cal)
            return (
              <span key={f.key} className="state-chip">
                {f.label} :{' '}
                {f.kind === 'link' && typeof v === 'string' && v ? (
                  <EntityChip id={v} />
                ) : f.kind === 'links' && Array.isArray(v) ? (
                  v.map((id) => <EntityChip key={String(id)} id={String(id)} />)
                ) : f.kind === 'date' ? (
                  formatDate(asWorldDate(v), cal) || '—'
                ) : f.kind === 'checkbox' ? (
                  v ? 'Oui' : 'Non'
                ) : (
                  String(v ?? '—') || '—'
                )}
              </span>
            )
          })}
          <button className="link-btn small" onClick={() => ws.show({ kind: 'timeline', focusId: entity.id })}>
            voir sur la frise
          </button>
        </>
      ) : (
        <span className="muted small">Choisis une date pour voir l'âge et l'état de cette fiche à ce moment.</span>
      )}
    </div>
  )
}
