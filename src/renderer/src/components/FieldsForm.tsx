import { useMemo } from 'react'
import type { FieldDef, Step } from '@shared/types'
import { formatDate, isTemporal, valueAt, type TemporalValue, type WorldDate } from '@shared/calendar'
import { api, assetUrl, errorMessage } from '../api'
import { useWorkspace } from '../state'
import { DateInput } from './DateInput'
import { ui } from './Dialogs'
import { EntityChip, EntityPicker } from './EntityPicker'

interface ImageValue {
  id: string
  file: string
}

/** Formulaire généré à partir de la liste des champs d'un type de fiche. */
export function FieldsForm({
  entityId,
  defs,
  values,
  onChange
}: {
  entityId: string
  defs: FieldDef[]
  values: Record<string, unknown>
  onChange: (key: string, value: unknown) => void
}) {
  const sections = useMemo(() => {
    const map = new Map<string, FieldDef[]>()
    for (const d of defs) {
      const s = d.section?.trim() || ''
      map.set(s, [...(map.get(s) ?? []), d])
    }
    return [...map.entries()]
  }, [defs])

  if (!defs.length) return null
  return (
    <div className="fields-form">
      {sections.map(([section, list]) => (
        <fieldset key={section || '_'} className="field-section">
          {section && <legend>{section}</legend>}
          <div className="field-grid">
            {list.map((d) => (
              <div key={d.key} className={`field ${d.kind === 'longtext' || d.kind === 'links' || d.kind === 'steps' ? 'wide' : ''}`}>
                <span className="field-label">{d.label}</span>
                {d.temporal && TEMPORAL_KINDS.includes(d.kind) ? (
                  <TemporalInput entityId={entityId} def={d} value={values[d.key]} onChange={(v) => onChange(d.key, v)} />
                ) : (
                  <FieldInput entityId={entityId} def={d} value={values[d.key]} onChange={(v) => onChange(d.key, v)} />
                )}
              </div>
            ))}
          </div>
        </fieldset>
      ))}
    </div>
  )
}

function FieldInput({
  entityId,
  def,
  value,
  onChange
}: {
  entityId: string
  def: FieldDef
  value: unknown
  onChange: (v: unknown) => void
}) {
  switch (def.kind) {
    case 'text':
      return <input className="input" value={typeof value === 'string' ? value : ''} onChange={(e) => onChange(e.target.value)} />
    case 'longtext':
      return (
        <textarea
          className="input autosize"
          rows={Math.min(12, Math.max(2, String(value ?? '').split('\n').length))}
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => onChange(e.target.value)}
        />
      )
    case 'number':
      return (
        <input
          className="input"
          type="number"
          value={typeof value === 'number' ? value : ''}
          onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
        />
      )
    case 'date':
      return <DateInput value={value} onChange={onChange} />
    case 'track':
      return <TrackSelect value={typeof value === 'string' ? value : ''} onChange={onChange} />
    case 'select':
      return (
        <select className="input" value={typeof value === 'string' ? value : ''} onChange={(e) => onChange(e.target.value || null)}>
          <option value="">—</option>
          {(def.options ?? []).map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
          {typeof value === 'string' && value && !(def.options ?? []).includes(value) && <option value={value}>{value}</option>}
        </select>
      )
    case 'checkbox':
      return (
        <label className="checkbox">
          <input type="checkbox" checked={value === true} onChange={(e) => onChange(e.target.checked)} /> Oui
        </label>
      )
    case 'link': {
      const id = typeof value === 'string' && value ? value : null
      return id ? (
        <div className="chips">
          <EntityChip id={id} onRemove={() => onChange(null)} />
        </div>
      ) : (
        <EntityPicker typeId={def.targetTypeId} exclude={[entityId]} onPick={(picked) => onChange(picked)} />
      )
    }
    case 'links': {
      const ids = Array.isArray(value) ? (value.filter((v) => typeof v === 'string') as string[]) : []
      return (
        <div className="chips">
          {ids.map((id) => (
            <EntityChip key={id} id={id} onRemove={() => onChange(ids.filter((x) => x !== id))} />
          ))}
          <EntityPicker typeId={def.targetTypeId} exclude={[entityId, ...ids]} onPick={(picked) => onChange([...ids, picked])} placeholder="Ajouter…" />
        </div>
      )
    }
    case 'steps':
      return <StepsInput steps={Array.isArray(value) ? (value as Step[]) : []} onChange={onChange} />
    case 'image': {
      const img = value && typeof value === 'object' && 'file' in value ? (value as ImageValue) : null
      const pick = async () => {
        try {
          const [asset] = await api.assets.pick(entityId, 'field')
          if (!asset) return
          if (img) await api.assets.remove(img.id)
          onChange({ id: asset.id, file: asset.file })
        } catch (err) {
          ui.toast(errorMessage(err), 'error')
        }
      }
      return (
        <div className="field-image">
          {img ? <img src={assetUrl(img.file)} alt="" onClick={pick} /> : <button className="btn small" onClick={pick}>Choisir une image</button>}
          {img && (
            <button
              className="btn small ghost"
              onClick={async () => {
                await api.assets.remove(img.id)
                onChange(null)
              }}
            >
              Retirer
            </button>
          )}
        </div>
      )
    }
  }
}

/** Liste ordonnée d'étapes (ex. étapes clés de l'arc d'un personnage), affichée comme une frise verticale. */
function StepsInput({ steps, onChange }: { steps: Step[]; onChange: (s: Step[]) => void }) {
  const update = (i: number, patch: Partial<Step>) => onChange(steps.map((s, j) => (j === i ? { ...s, ...patch } : s)))
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir
    if (j < 0 || j >= steps.length) return
    const list = [...steps]
    ;[list[i], list[j]] = [list[j], list[i]]
    onChange(list)
  }
  return (
    <div className="steps">
      {steps.map((s, i) => (
        <div key={s.id} className="step">
          <div className="step-marker">
            <span className="step-dot">{i + 1}</span>
          </div>
          <div className="step-body">
            <div className="row gap">
              <input className="input small grow step-title" placeholder="Ce qui se passe" value={s.title} onChange={(e) => update(i, { title: e.target.value })} />
              <input className="input small step-when" placeholder="Quand ?" value={s.when} onChange={(e) => update(i, { when: e.target.value })} />
              <button className="tool" title="Monter" disabled={i === 0} onClick={() => move(i, -1)}>
                ▲
              </button>
              <button className="tool" title="Descendre" disabled={i === steps.length - 1} onClick={() => move(i, 1)}>
                ▼
              </button>
              <button className="chip-x" title="Supprimer l'étape" onClick={() => onChange(steps.filter((_, j) => j !== i))}>
                ×
              </button>
            </div>
            <textarea
              className="input step-note"
              rows={Math.max(1, s.note.split('\n').length)}
              placeholder="Détails, conséquences…"
              value={s.note}
              onChange={(e) => update(i, { note: e.target.value })}
            />
          </div>
        </div>
      ))}
      <button
        className="btn small"
        onClick={() => onChange([...steps, { id: crypto.randomUUID(), title: '', when: '', note: '' }])}
      >
        + Ajouter une étape
      </button>
    </div>
  )
}

/** Types de champs qui peuvent évoluer dans le temps. */
export const TEMPORAL_KINDS: FieldDef['kind'][] = ['text', 'number', 'select', 'checkbox', 'link', 'links', 'date']

function TrackSelect({ value, onChange }: { value: string; onChange: (v: unknown) => void }) {
  const { tracks } = useWorkspace()
  return (
    <select className="input" value={value} onChange={(e) => onChange(e.target.value || null)}>
      <option value="">Histoire du monde (par défaut)</option>
      {tracks
        .filter((t) => t.kind !== 'character' && t.id !== 'world')
        .map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
    </select>
  )
}

/** Résumé lisible d'une valeur (pour l'aperçu « à cette date »). */
function ValuePreview({ def, value }: { def: FieldDef; value: unknown }) {
  const { calendar } = useWorkspace()
  if (value == null || value === '' || (Array.isArray(value) && !value.length)) return <span className="muted">—</span>
  if (def.kind === 'link') return <EntityChip id={String(value)} />
  if (def.kind === 'links') return <>{(value as string[]).map((id) => <EntityChip key={id} id={id} />)}</>
  if (def.kind === 'checkbox') return <>{value ? 'Oui' : 'Non'}</>
  if (def.kind === 'date') return <>{formatDate(value as WorldDate, calendar)}</>
  return <>{String(value)}</>
}

/**
 * Champ qui évolue dans le temps : une valeur de départ, puis des changements
 * datés (« À partir de l'an 310 : Faction Y »).
 */
function TemporalInput({ entityId, def, value, onChange }: { entityId: string; def: FieldDef; value: unknown; onChange: (v: unknown) => void }) {
  const { calendar, currentDate } = useWorkspace()
  const tv: TemporalValue = isTemporal(value) ? value : { __temporal: true, initial: value ?? null, changes: [] }
  // Sans changement daté, on garde une valeur simple.
  const emit = (next: TemporalValue) => onChange(next.changes.length ? next : next.initial)
  const setChange = (i: number, patch: Partial<TemporalValue['changes'][number]>) =>
    emit({ ...tv, changes: tv.changes.map((c, j) => (j === i ? { ...c, ...patch } : c)) })

  return (
    <div className="temporal">
      {tv.changes.length > 0 && <span className="temporal-when">Au départ</span>}
      <FieldInput entityId={entityId} def={def} value={tv.initial} onChange={(v) => emit({ ...tv, initial: v })} />
      {tv.changes.map((c, i) => (
        <div key={c.id} className="temporal-change">
          <div className="temporal-row">
            <span className="temporal-when">À partir de</span>
            <DateInput compact value={c.from} onChange={(d) => d && setChange(i, { from: d })} />
            <button className="chip-x" title="Supprimer ce changement" onClick={() => emit({ ...tv, changes: tv.changes.filter((_, j) => j !== i) })}>
              ×
            </button>
          </div>
          <FieldInput entityId={entityId} def={def} value={c.value} onChange={(v) => setChange(i, { value: v })} />
        </div>
      ))}
      <div className="row gap">
        <button
          className="link-btn small"
          onClick={() =>
            emit({
              ...tv,
              changes: [...tv.changes, { id: crypto.randomUUID(), from: currentDate ?? { y: 0 }, value: null }]
            })
          }
        >
          + changement daté
        </button>
        {currentDate && tv.changes.length > 0 && (
          <span className="temporal-now">
            {formatDate(currentDate, calendar)} : <ValuePreview def={def} value={valueAt(tv, currentDate, calendar)} />
          </span>
        )}
      </div>
    </div>
  )
}
