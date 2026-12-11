import { useEffect, useMemo, useState } from 'react'
import type { FieldDef, FieldFilter, FieldOp, SearchQuery, SearchResult } from '@shared/types'
import { FREE_TYPE } from '@shared/types'
import { api, errorMessage } from '../api'
import { typeLook, useWorkspace, ws } from '../state'
import { ui } from './Dialogs'
import { DateInput } from './DateInput'
import { EntityChip, EntityPicker } from './EntityPicker'
import { Snippet } from './SearchPalette'

const OPS: Record<FieldOp, string> = {
  eq: 'est',
  contains: 'contient',
  gt: 'supérieur à',
  lt: 'inférieur à',
  notempty: 'est rempli',
  empty: 'est vide'
}

function opsFor(def: FieldDef | undefined): FieldOp[] {
  switch (def?.kind) {
    case 'number':
    case 'date':
      return ['eq', 'gt', 'lt', 'notempty', 'empty']
    case 'link':
    case 'links':
    case 'select':
    case 'checkbox':
      return ['eq', 'notempty', 'empty']
    default:
      return ['contains', 'eq', 'notempty', 'empty']
  }
}

/** Recherche avec filtres combinés, par ex. « personnages de la faction X vivants en l'an 300 ». */
export function AdvancedSearch({ savedId }: { savedId?: string }) {
  const state = useWorkspace()
  const saved = savedId ? state.saved.find((s) => s.id === savedId) : undefined
  const [query, setQuery] = useState<SearchQuery>(saved?.query ?? {})
  const [results, setResults] = useState<SearchResult[]>([])

  useEffect(() => {
    const t = setTimeout(() => {
      api.search
        .run(query)
        .then(setResults)
        .catch((err) => ui.toast(errorMessage(err), 'error'))
    }, 150)
    return () => clearTimeout(t)
  }, [query, state.entities])

  // Champs disponibles : ceux des types sélectionnés (ou de tous les types).
  const fieldChoices = useMemo(() => {
    const types = query.typeIds?.length ? state.types.filter((t) => query.typeIds!.includes(t.id)) : state.types
    const map = new Map<string, { def: FieldDef; typeNames: string[] }>()
    for (const t of types)
      for (const f of t.fields) {
        if (f.kind === 'image') continue
        const entry = map.get(f.key) ?? { def: f, typeNames: [] }
        entry.typeNames.push(t.name)
        map.set(f.key, entry)
      }
    return [...map.values()].map(({ def, typeNames }) => ({
      def,
      label: types.length > 1 ? `${def.label} (${typeNames.join(', ')})` : def.label
    }))
  }, [state.types, query.typeIds])

  const set = (patch: Partial<SearchQuery>) => setQuery((q) => ({ ...q, ...patch }))
  const toggle = (list: string[] | undefined, v: string) => (list?.includes(v) ? list.filter((x) => x !== v) : [...(list ?? []), v])
  const filters = query.fieldFilters ?? []
  const setFilter = (i: number, f: FieldFilter) => set({ fieldFilters: filters.map((x, j) => (j === i ? f : x)) })

  const saveSearch = async () => {
    const name = await ui.prompt('Nom de la recherche', saved?.name ?? '', 'Ex. : Membres vivants de l’Ordre')
    if (!name) return
    try {
      const s = await api.search.save({ id: saved?.id ?? '', name, query })
      await ws.reloadSaved()
      ui.toast(`Recherche « ${s.name} » enregistrée`)
    } catch (err) {
      ui.toast(errorMessage(err), 'error')
    }
  }

  return (
    <div className="advanced-search">
      <div className="row space">
        <h1>{saved ? `🔖 ${saved.name}` : 'Recherche avancée'}</h1>
        <div className="row gap">
          {saved && (
            <button
              className="btn danger ghost"
              onClick={async () => {
                if (!(await ui.confirm(`Supprimer la recherche « ${saved.name} » ?`, undefined, 'Supprimer', true))) return
                await api.search.removeSaved(saved.id)
                await ws.reloadSaved()
                ws.show({ kind: 'search' })
              }}
            >
              Supprimer
            </button>
          )}
          <button className="btn primary" onClick={saveSearch}>
            🔖 {saved ? 'Mettre à jour' : 'Enregistrer la recherche'}
          </button>
        </div>
      </div>

      <div className="search-filters">
        <label className="field">
          <span className="field-label">Texte</span>
          <input className="input" placeholder="Nom, alias ou mot dans les notes…" value={query.text ?? ''} onChange={(e) => set({ text: e.target.value })} />
        </label>

        <div className="field">
          <span className="field-label">Types</span>
          <div className="chips">
            {[{ id: FREE_TYPE, name: 'Fiche libre', icon: '📝', color: '#9aa0a6' }, ...state.types].map((t) => (
              <button
                key={t.id}
                className={`chip toggle ${query.typeIds?.includes(t.id) ? 'on' : ''}`}
                style={{ borderColor: t.color }}
                onClick={() => set({ typeIds: toggle(query.typeIds, t.id) })}
              >
                {t.icon} {t.name}
              </button>
            ))}
          </div>
        </div>

        {state.tags.length > 0 && (
          <div className="field">
            <span className="field-label">Tags (tous requis)</span>
            <div className="chips">
              {state.tags.map((t) => (
                <button
                  key={t.id}
                  className={`chip toggle ${query.tagIds?.includes(t.id) ? 'on' : ''}`}
                  style={{ borderColor: t.color }}
                  onClick={() => set({ tagIds: toggle(query.tagIds, t.id) })}
                >
                  #{t.name}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="field">
          <span className="field-label">À la date</span>
          <div className="row gap wrap">
            <DateInput
              value={query.at ?? (query.aliveAt != null ? { y: query.aliveAt } : null)}
              onChange={(d) => set({ at: d ?? undefined, aliveAt: undefined, aliveOnly: query.aliveOnly ?? query.aliveAt != null })}
            />
            <label className="checkbox small">
              <input
                type="checkbox"
                checked={!!(query.aliveOnly ?? query.aliveAt != null)}
                onChange={(e) => set({ aliveOnly: e.target.checked, at: query.at ?? (query.aliveAt != null ? { y: query.aliveAt } : undefined), aliveAt: undefined })}
              />{' '}
              seulement les vivants à cette date
            </label>
          </div>
          <span className="muted small">Les champs qui évoluent dans le temps (faction, statut…) sont évalués à cette date.</span>
        </div>

        <div className="field">
          <span className="field-label">Champs</span>
          {filters.map((f, i) => {
            const def = fieldChoices.find((c) => c.def.key === f.key)?.def
            const ops = opsFor(def)
            return (
              <div key={i} className="row gap filter-row">
                <select className="input small" value={f.key} onChange={(e) => setFilter(i, { key: e.target.value, op: opsFor(fieldChoices.find((c) => c.def.key === e.target.value)?.def)[0] })}>
                  {fieldChoices.map((c) => (
                    <option key={c.def.key} value={c.def.key}>
                      {c.label}
                    </option>
                  ))}
                </select>
                <select className="input small" value={f.op} onChange={(e) => setFilter(i, { ...f, op: e.target.value as FieldOp })}>
                  {ops.map((o) => (
                    <option key={o} value={o}>
                      {OPS[o]}
                    </option>
                  ))}
                </select>
                {f.op !== 'empty' && f.op !== 'notempty' && <FilterValue def={def} value={f.value} onChange={(value) => setFilter(i, { ...f, value })} />}
                <button className="chip-x" onClick={() => set({ fieldFilters: filters.filter((_, j) => j !== i) })}>
                  ×
                </button>
              </div>
            )
          })}
          {fieldChoices.length > 0 && (
            <button
              className="btn small"
              onClick={() => set({ fieldFilters: [...filters, { key: fieldChoices[0].def.key, op: opsFor(fieldChoices[0].def)[0] }] })}
            >
              + Ajouter un filtre de champ
            </button>
          )}
        </div>
      </div>

      <h3 className="section-title">
        {results.length} résultat{results.length > 1 ? 's' : ''}
      </h3>
      <div className="search-results">
        {results.map((r) => {
          const e = state.entityById.get(r.entity.id) ?? r.entity
          const look = typeLook(state, e.typeId)
          return (
            <button key={e.id} className="palette-row" onClick={() => ws.openEntity(e.id)}>
              <span className="palette-icon">{look.icon}</span>
              <span className="grow">
                {e.name}
                {r.snippet && <Snippet text={r.snippet} />}
              </span>
              <span className="muted small">{look.name}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

function FilterValue({ def, value, onChange }: { def: FieldDef | undefined; value: FieldFilter['value']; onChange: (v: FieldFilter['value']) => void }) {
  if (def?.kind === 'link' || def?.kind === 'links') {
    return typeof value === 'string' && value ? (
      <EntityChip id={value} onRemove={() => onChange(undefined)} />
    ) : (
      <EntityPicker typeId={def.targetTypeId} onPick={onChange} placeholder="Choisir une fiche…" />
    )
  }
  if (def?.kind === 'select') {
    return (
      <select className="input small" value={String(value ?? '')} onChange={(e) => onChange(e.target.value)}>
        <option value="">—</option>
        {(def.options ?? []).map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
    )
  }
  if (def?.kind === 'checkbox') {
    return (
      <select className="input small" value={value === true ? 'true' : 'false'} onChange={(e) => onChange(e.target.value === 'true')}>
        <option value="true">Oui</option>
        <option value="false">Non</option>
      </select>
    )
  }
  if (def?.kind === 'date') {
    return <DateInput compact value={value} onChange={(d) => onChange(d ?? undefined)} />
  }
  if (def?.kind === 'number') {
    return <input className="input small" type="number" value={typeof value === 'number' ? value : ''} onChange={(e) => onChange(e.target.value === '' ? undefined : Number(e.target.value))} />
  }
  return <input className="input small" value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} />
}
