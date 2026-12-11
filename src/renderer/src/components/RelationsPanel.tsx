import { useEffect, useMemo, useState } from 'react'
import type { Relation } from '@shared/types'
import { api, errorMessage } from '../api'
import { formatPeriod, relationFromSide, useWorkspace, ws } from '../state'
import { ui } from './Dialogs'
import { EntityChip, EntityPicker } from './EntityPicker'

/** Choix d'une relation « dans un sens » : typeId + sens (fwd = cette fiche est la source). */
interface DirectedChoice {
  value: string
  label: string
  typeId: string
  reverse: boolean
  color: string
}

interface Draft {
  id: string
  choice: string
  otherId: string | null
  start: string
  end: string
  note: string
}

const emptyDraft = (choice: string): Draft => ({ id: '', choice, otherId: null, start: '', end: '', note: '' })

/** Section « Relations » d'une fiche : liste, ajout et modification. */
export function RelationsPanel({ entityId, isCharacter }: { entityId: string; isCharacter: boolean }) {
  const state = useWorkspace()
  const [relations, setRelations] = useState<Relation[]>([])
  const [draft, setDraft] = useState<Draft | null>(null)

  useEffect(() => {
    api.relations
      .list(entityId)
      .then(setRelations)
      .catch((err) => ui.toast(errorMessage(err), 'error'))
  }, [entityId, state.relationsVersion, state.entities.length])

  // Chaque type orienté donne deux choix (« Parent de » / « Enfant de »).
  const choices = useMemo<DirectedChoice[]>(() => {
    const out: DirectedChoice[] = []
    for (const t of state.relationTypes) {
      out.push({ value: `${t.id}:fwd`, label: t.label, typeId: t.id, reverse: false, color: t.color })
      if (t.inverseLabel) out.push({ value: `${t.id}:rev`, label: t.inverseLabel, typeId: t.id, reverse: true, color: t.color })
    }
    return out
  }, [state.relationTypes])

  const grouped = useMemo(() => {
    const map = new Map<string, { label: string; color: string; items: { r: Relation; otherId: string }[] }>()
    for (const r of relations) {
      const type = state.relationTypeById.get(r.typeId)
      const { label, otherId } = relationFromSide(r, type, entityId)
      const key = `${r.typeId}:${label}`
      const g = map.get(key) ?? { label, color: type?.color ?? '#888', items: [] }
      g.items.push({ r, otherId })
      map.set(key, g)
    }
    return [...map.values()]
  }, [relations, state.relationTypeById, entityId])

  const edit = (r: Relation) => {
    const type = state.relationTypeById.get(r.typeId)
    const reverse = r.toId === entityId && !!type?.inverseLabel
    setDraft({
      id: r.id,
      choice: `${r.typeId}:${reverse ? 'rev' : 'fwd'}`,
      otherId: r.fromId === entityId ? r.toId : r.fromId,
      start: r.start?.toString() ?? '',
      end: r.end?.toString() ?? '',
      note: r.note
    })
  }

  const save = async () => {
    if (!draft?.otherId) return
    const c = choices.find((x) => x.value === draft.choice)
    if (!c) return
    try {
      await api.relations.save({
        id: draft.id,
        typeId: c.typeId,
        fromId: c.reverse ? draft.otherId : entityId,
        toId: c.reverse ? entityId : draft.otherId,
        start: draft.start === '' ? null : Number(draft.start),
        end: draft.end === '' ? null : Number(draft.end),
        note: draft.note
      })
      setDraft(null)
      ws.relationsChanged()
    } catch (err) {
      ui.toast(errorMessage(err), 'error')
    }
  }

  const remove = async (r: Relation, otherId: string) => {
    const other = state.entityById.get(otherId)?.name ?? '?'
    if (!(await ui.confirm('Supprimer cette relation ?', `La relation avec « ${other} » sera supprimée.`, 'Supprimer', true))) return
    await api.relations.remove(r.id)
    ws.relationsChanged()
  }

  return (
    <div className="relations-panel">
      <div className="row space">
        <h3 className="section-title">Relations</h3>
        <div className="row gap">
          {isCharacter && (
            <button className="btn small ghost" onClick={() => ws.show({ kind: 'family', focusId: entityId })}>
              🌳 Arbre
            </button>
          )}
          <button className="btn small ghost" onClick={() => ws.show({ kind: 'graph', focusId: entityId })}>
            🕸️ Graphe
          </button>
          <button className="btn small" onClick={() => setDraft(emptyDraft(choices[0]?.value ?? ''))}>
            + Relation
          </button>
        </div>
      </div>

      {relations.length === 0 && !draft && <p className="muted small">Aucune relation. Ajoute des alliés, ennemis, parents, amours…</p>}

      {grouped.map((g) => (
        <div key={g.label} className="relation-group">
          <span className="relation-label" style={{ color: g.color, borderColor: g.color }}>
            {g.label}
          </span>
          <div className="relation-items">
            {g.items.map(({ r, otherId }) => (
              <div key={r.id} className="relation-item">
                <EntityChip id={otherId} />
                {formatPeriod(r.start, r.end) && <span className="muted small">{formatPeriod(r.start, r.end)}</span>}
                {r.note && <span className="relation-note">{r.note}</span>}
                <span className="relation-actions">
                  <button className="link-btn small" onClick={() => edit(r)}>
                    modifier
                  </button>
                  <button className="chip-x" title="Supprimer" onClick={() => remove(r, otherId)}>
                    ×
                  </button>
                </span>
              </div>
            ))}
          </div>
        </div>
      ))}

      {draft && (
        <div className="relation-form">
          <div className="row gap wrap">
            <select className="input small" value={draft.choice} onChange={(e) => setDraft({ ...draft, choice: e.target.value })}>
              {choices.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
            {draft.otherId ? (
              <EntityChip id={draft.otherId} onRemove={() => setDraft({ ...draft, otherId: null })} />
            ) : (
              <EntityPicker exclude={[entityId]} onPick={(id) => setDraft({ ...draft, otherId: id })} placeholder="Avec qui ?" />
            )}
          </div>
          <div className="row gap wrap">
            <input className="input small year" type="number" placeholder="Début (année)" value={draft.start} onChange={(e) => setDraft({ ...draft, start: e.target.value })} />
            <input className="input small year" type="number" placeholder="Fin (année)" value={draft.end} onChange={(e) => setDraft({ ...draft, end: e.target.value })} />
            <input className="input small grow" placeholder="Note (facultatif)" value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} />
          </div>
          <div className="row gap">
            <button className="btn small" onClick={() => setDraft(null)}>
              Annuler
            </button>
            <button className="btn small primary" disabled={!draft.otherId} onClick={save}>
              {draft.id ? 'Enregistrer' : 'Ajouter'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
