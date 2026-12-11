import { useMemo } from 'react'
import type { FieldDef, Step } from '@shared/types'
import { api, assetUrl, errorMessage } from '../api'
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
                <FieldInput entityId={entityId} def={d} value={values[d.key]} onChange={(v) => onChange(d.key, v)} />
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
    case 'date':
      return (
        <input
          className="input"
          type="number"
          placeholder={def.kind === 'date' ? 'Année' : ''}
          value={typeof value === 'number' ? value : ''}
          onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
        />
      )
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
