import { useEffect, useState } from 'react'
import type { EntityType, FamilyRole, FieldDef, FieldKind, RelationType } from '@shared/types'
import { api, errorMessage } from '../api'
import { useWorkspace, ws } from '../state'
import { ui } from './Dialogs'
import { TEMPORAL_KINDS } from './FieldsForm'

const KINDS: Record<FieldKind, string> = {
  text: 'Texte court',
  longtext: 'Texte long',
  number: 'Nombre',
  date: 'Date (année)',
  select: 'Liste de choix',
  checkbox: 'Case à cocher',
  link: 'Lien vers une fiche',
  links: 'Liens vers plusieurs fiches',
  image: 'Image',
  steps: "Liste d'étapes",
  track: 'Piste de la frise'
}

const ICONS = ['📄', '👤', '🏰', '⚔️', '🗝️', '🐉', '✨', '📜', '📅', '🚀', '🌋', '🧪', '🪄', '⚙️', '🏛️', '🌿', '💎', '🛡️', '🗺️', '🎭']

const newKey = (label: string): string =>
  (label
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .toLowerCase() || 'champ') +
  '_' +
  Math.random().toString(36).slice(2, 6)

/** Création et modification des types de fiches et de leurs champs. */
export function TypeManager({ initialTypeId }: { initialTypeId?: string }) {
  const state = useWorkspace()
  const [selected, setSelected] = useState<string | null>(initialTypeId ?? state.types[0]?.id ?? null)
  const [draft, setDraft] = useState<EntityType | null>(null)
  const [dirty, setDirty] = useState(false)

  useEffect(() => {
    const t = state.types.find((x) => x.id === selected)
    setDraft(t ? structuredClone(t) : null)
    setDirty(false)
    // On ne recharge le brouillon que quand on change de type sélectionné.
  }, [selected])

  const edit = (patch: Partial<EntityType>) => {
    setDraft((d) => (d ? { ...d, ...patch } : d))
    setDirty(true)
  }
  const editField = (i: number, patch: Partial<FieldDef>) => edit({ fields: draft!.fields.map((f, j) => (j === i ? { ...f, ...patch } : f)) })
  const moveField = (i: number, dir: -1 | 1) => {
    const list = [...draft!.fields]
    const j = i + dir
    if (j < 0 || j >= list.length) return
    ;[list[i], list[j]] = [list[j], list[i]]
    edit({ fields: list })
  }

  const select = async (id: string | null) => {
    if (dirty && !(await ui.confirm('Modifications non enregistrées', 'Abandonner les changements de ce type ?', 'Abandonner', true))) return
    setSelected(id)
  }

  const save = async () => {
    if (!draft) return
    try {
      const saved = await api.types.save(draft)
      await ws.reloadTypes()
      setDraft(structuredClone(saved))
      setSelected(saved.id)
      setDirty(false)
      ui.toast(`Type « ${saved.name} » enregistré`)
    } catch (err) {
      ui.toast(errorMessage(err), 'error')
    }
  }

  const create = async () => {
    const name = await ui.prompt('Nouveau type de fiche', '', 'Ex. : Vaisseau, Sortilège, Planète…')
    if (!name) return
    try {
      const t = await api.types.save({ id: '', name, icon: '📄', color: '#6d9dc5', fields: [], builtin: false, sort: 0 })
      await ws.reloadTypes()
      setSelected(t.id)
      setDraft(structuredClone(t))
      setDirty(false)
    } catch (err) {
      ui.toast(errorMessage(err), 'error')
    }
  }

  const remove = async () => {
    if (!draft) return
    const count = state.entities.filter((e) => e.typeId === draft.id).length
    const ok = await ui.confirm(
      `Supprimer le type « ${draft.name} » ?`,
      count ? `Ses ${count} fiche(s) deviendront des fiches libres (rien n'est perdu).` : undefined,
      'Supprimer',
      true
    )
    if (!ok) return
    try {
      await api.types.remove(draft.id)
      await ws.reloadTypes()
      await ws.reloadEntities()
      setDirty(false)
      setSelected(null)
    } catch (err) {
      ui.toast(errorMessage(err), 'error')
    }
  }

  return (
    <div className="type-manager">
      <div className="type-list">
        <h2>Types de fiches</h2>
        {state.types.map((t) => (
          <button key={t.id} className={`nav-item ${t.id === selected ? 'active' : ''}`} onClick={() => select(t.id)}>
            <span className="nav-icon">{t.icon}</span>
            <span className="nav-label">{t.name}</span>
            <span className="tag-dot" style={{ background: t.color }} />
          </button>
        ))}
        <button className="btn small" onClick={create}>
          + Nouveau type
        </button>

        <h2 className="type-list-title">Types de relations</h2>
        {state.relationTypes.map((t) => (
          <button key={t.id} className={`nav-item ${selected === `rel:${t.id}` ? 'active' : ''}`} onClick={() => select(`rel:${t.id}`)}>
            <span className="relation-swatch" style={{ background: t.color }} />
            <span className="nav-label">{t.label}</span>
          </button>
        ))}
        <button
          className="btn small"
          onClick={async () => {
            const label = await ui.prompt('Nouveau type de relation', '', 'Ex. : Doit une dette à, Suzerain de…')
            if (!label) return
            try {
              const t = await api.relations.saveType({ id: '', label, inverseLabel: null, color: '#b8a1d9', family: null, builtin: false, sort: 0 })
              await ws.reloadRelationTypes()
              select(`rel:${t.id}`)
            } catch (err) {
              ui.toast(errorMessage(err), 'error')
            }
          }}
        >
          + Nouvelle relation
        </button>
      </div>

      {selected?.startsWith('rel:') ? (
        <RelationTypeEditor key={selected} id={selected.slice(4)} onRemoved={() => setSelected(null)} />
      ) : draft ? (
        <div className="type-editor">
          <div className="row space">
            <h1>
              {draft.icon} {draft.name}
            </h1>
            <div className="row gap">
              {!draft.builtin && (
                <button className="btn danger ghost" onClick={remove}>
                  Supprimer le type
                </button>
              )}
              <button className="btn primary" disabled={!dirty} onClick={save}>
                Enregistrer
              </button>
            </div>
          </div>

          <div className="row gap wrap">
            <label className="field">
              <span className="field-label">Nom</span>
              <input className="input" value={draft.name} onChange={(e) => edit({ name: e.target.value })} />
            </label>
            <label className="field">
              <span className="field-label">Couleur</span>
              <input type="color" value={draft.color} onChange={(e) => edit({ color: e.target.value })} />
            </label>
            <div className="field">
              <span className="field-label">Icône</span>
              <div className="icon-picker">
                <input className="input small icon-input" value={draft.icon} onChange={(e) => edit({ icon: e.target.value })} />
                {ICONS.map((i) => (
                  <button key={i} className={`icon-option ${draft.icon === i ? 'on' : ''}`} onClick={() => edit({ icon: i })}>
                    {i}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <h3 className="section-title">Champs</h3>
          <p className="muted small">
            Renommer un champ ne fait pas perdre les valeurs déjà saisies. Les « sections » regroupent les champs dans la fiche.
          </p>
          <div className="field-defs">
            {draft.fields.map((f, i) => (
              <div key={f.key} className="field-def">
                <div className="field-def-order">
                  <button className="tool" onClick={() => moveField(i, -1)} disabled={i === 0}>
                    ▲
                  </button>
                  <button className="tool" onClick={() => moveField(i, 1)} disabled={i === draft.fields.length - 1}>
                    ▼
                  </button>
                </div>
                <input className="input small" value={f.label} placeholder="Nom du champ" onChange={(e) => editField(i, { label: e.target.value })} />
                <select className="input small" value={f.kind} onChange={(e) => editField(i, { kind: e.target.value as FieldKind })}>
                  {Object.entries(KINDS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
                {f.kind === 'select' && (
                  <input
                    className="input small grow"
                    placeholder="Choix séparés par des virgules"
                    defaultValue={(f.options ?? []).join(', ')}
                    onBlur={(e) =>
                      editField(i, {
                        options: e.target.value
                          .split(',')
                          .map((x) => x.trim())
                          .filter(Boolean)
                      })
                    }
                  />
                )}
                {(f.kind === 'link' || f.kind === 'links') && (
                  <select className="input small" value={f.targetTypeId ?? ''} onChange={(e) => editField(i, { targetTypeId: e.target.value || null })}>
                    <option value="">N'importe quelle fiche</option>
                    {state.types.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.icon} {t.name}
                      </option>
                    ))}
                  </select>
                )}
                <input className="input small section-input" placeholder="Section" value={f.section ?? ''} onChange={(e) => editField(i, { section: e.target.value })} />
                {TEMPORAL_KINDS.includes(f.kind) && (
                  <label className="checkbox small" title="La valeur peut changer selon la date (ex. allégeance)">
                    <input type="checkbox" checked={!!f.temporal} onChange={(e) => editField(i, { temporal: e.target.checked })} /> Évolue dans le temps
                  </label>
                )}
                <button className="chip-x" title="Supprimer le champ" onClick={() => edit({ fields: draft.fields.filter((_, j) => j !== i) })}>
                  ×
                </button>
              </div>
            ))}
          </div>
          <button
            className="btn small"
            onClick={async () => {
              const label = await ui.prompt('Nom du nouveau champ')
              if (label) edit({ fields: [...draft.fields, { key: newKey(label), label, kind: 'text' }] })
            }}
          >
            + Ajouter un champ
          </button>
        </div>
      ) : (
        <div className="empty-state">Choisis un type à gauche, ou crée-en un nouveau.</div>
      )}
    </div>
  )
}

const FAMILY_ROLES: { value: FamilyRole | ''; label: string }[] = [
  { value: '', label: 'Aucun' },
  { value: 'parent', label: 'Parent → enfant' },
  { value: 'spouse', label: 'Couple' },
  { value: 'sibling', label: 'Fratrie' }
]

/** Modification d'un type de relation (enregistrée à chaque changement). */
function RelationTypeEditor({ id, onRemoved }: { id: string; onRemoved: () => void }) {
  const state = useWorkspace()
  const type = state.relationTypeById.get(id)
  const [label, setLabel] = useState(type?.label ?? '')
  const [inverse, setInverse] = useState(type?.inverseLabel ?? '')
  if (!type) return <div className="empty-state">Type de relation introuvable.</div>

  const save = async (patch: Partial<RelationType>) => {
    try {
      await api.relations.saveType({ ...type, ...patch })
      await ws.reloadRelationTypes()
    } catch (err) {
      ui.toast(errorMessage(err), 'error')
    }
  }

  const remove = async () => {
    const count = (await api.relations.list()).filter((r) => r.typeId === id).length
    const ok = await ui.confirm(
      `Supprimer « ${type.label} » ?`,
      count ? `${count} relation(s) de ce type seront supprimées définitivement.` : undefined,
      'Supprimer',
      true
    )
    if (!ok) return
    try {
      await api.relations.removeType(id)
      await ws.reloadRelationTypes()
      onRemoved()
    } catch (err) {
      ui.toast(errorMessage(err), 'error')
    }
  }

  return (
    <div className="type-editor">
      <div className="row space">
        <h1>
          <span className="relation-swatch big" style={{ background: type.color }} /> {type.label}
        </h1>
        {!type.builtin && (
          <button className="btn danger ghost" onClick={remove}>
            Supprimer le type
          </button>
        )}
      </div>
      <p className="muted small">Les modifications sont enregistrées automatiquement.</p>
      <div className="relation-type-form">
        <label className="field">
          <span className="field-label">Libellé depuis la fiche source</span>
          <input className="input" value={label} placeholder="Ex. : Mentor de" onChange={(e) => setLabel(e.target.value)} onBlur={() => label.trim() && label !== type.label && save({ label })} />
        </label>
        <label className="field">
          <span className="field-label">Libellé depuis l'autre fiche (vide = relation symétrique)</span>
          <input
            className="input"
            value={inverse}
            placeholder="Ex. : Élève de"
            onChange={(e) => setInverse(e.target.value)}
            onBlur={() => inverse !== (type.inverseLabel ?? '') && save({ inverseLabel: inverse.trim() || null })}
          />
        </label>
        <div className="row gap wrap">
          <label className="field">
            <span className="field-label">Couleur dans le graphe</span>
            <input type="color" value={type.color} onChange={(e) => save({ color: e.target.value })} />
          </label>
          <label className="field">
            <span className="field-label">Rôle dans l'arbre généalogique</span>
            <select
              className="input small"
              value={type.family ?? ''}
              disabled={type.builtin}
              onChange={(e) => save({ family: (e.target.value || null) as FamilyRole | null })}
            >
              {FAMILY_ROLES.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        {type.builtin && <p className="muted small">Type fourni : le libellé et la couleur sont modifiables, pas le rôle familial.</p>}
      </div>
    </div>
  )
}
