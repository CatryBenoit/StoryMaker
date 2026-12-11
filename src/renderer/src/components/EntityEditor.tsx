import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Backlink, Entity, EntityPatch, RichNode, StoryKind } from '@shared/types'
import { STORY_KIND_ICON } from '@shared/story'
import { api, assetUrl, errorMessage } from '../api'
import { typeLook, useWorkspace, ws } from '../state'
import { ui } from './Dialogs'
import { FieldsForm } from './FieldsForm'
import { Gallery } from './Gallery'
import { RelationsPanel } from './RelationsPanel'
import { StateAtDate } from './StateAtDate'
import { RichEditor } from './RichEditor'
import { TagInput } from './TagInput'
import { LanguageBuilder, Questionnaire } from './ToolsView'
import { AiButtons } from './AiView'

type SaveState = 'saved' | 'dirty' | 'saving' | 'error'

export function EntityEditor({ id }: { id: string }) {
  const state = useWorkspace()
  const [entity, setEntity] = useState<Entity | null>(null)
  const [missing, setMissing] = useState(false)
  const [saveState, setSaveState] = useState<SaveState>('saved')
  const pending = useRef<EntityPatch>({})
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    api.entities
      .get(id)
      .then((e) => (e ? setEntity(e) : setMissing(true)))
      .catch((err) => ui.toast(errorMessage(err), 'error'))
  }, [id])

  // Enregistrement automatique : les changements sont regroupés puis envoyés.
  const flush = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    const patch = pending.current
    if (!Object.keys(patch).length) return
    pending.current = {}
    setSaveState('saving')
    try {
      const saved = await api.entities.update(id, patch)
      ws.upsertEntity(saved)
      setSaveState(Object.keys(pending.current).length ? 'dirty' : 'saved')
    } catch (err) {
      pending.current = { ...patch, ...pending.current }
      setSaveState('error')
      ui.toast(errorMessage(err), 'error')
    }
  }, [id])

  const flushRef = useRef(flush)
  flushRef.current = flush
  useEffect(() => () => void flushRef.current(), [])

  const change = useCallback((patch: EntityPatch) => {
    setEntity((e) => (e ? { ...e, ...patch, fields: patch.fields ?? e.fields } as Entity : e))
    pending.current = { ...pending.current, ...patch }
    setSaveState('dirty')
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => flushRef.current(), 600)
  }, [])

  const onContent = useCallback((content: RichNode) => change({ content }), [change])

  if (missing) return <div className="empty-state">Cette fiche n'existe plus.</div>
  if (!entity) return <div className="loading">Chargement…</div>

  const type = entity.typeId ? state.typeById.get(entity.typeId) : undefined
  const look = typeLook(state, entity.typeId)

  const setName = (name: string) => {
    ws.patchEntity(id, { name }) // les mentions affichent le nouveau nom pendant la frappe
    change({ name })
  }

  const changeType = async (typeId: string | null) => {
    if (typeId === entity.typeId) return
    if (entity.typeId) {
      const target = typeId ? state.typeById.get(typeId)?.name : 'Fiche libre'
      const ok = await ui.confirm(
        `Convertir en « ${target} » ?`,
        'Les valeurs des champs actuels sont conservées dans la fiche, mais seuls les champs du nouveau type seront affichés.',
        'Convertir'
      )
      if (!ok) return
    }
    change({ typeId })
    await flush()
  }

  const remove = async () => {
    const links = await api.entities.backlinks(id)
    const ok = await ui.confirm(
      `Supprimer « ${entity.name} » ?`,
      <>
        <p>La fiche et ses images seront supprimées définitivement.</p>
        {links.length > 0 && (
          <p>
            Elle est citée {links.length} fois : ces liens apparaîtront en rouge comme <b>liens cassés</b>.
          </p>
        )}
      </>,
      'Supprimer',
      true
    )
    if (!ok) return
    pending.current = {}
    if (timer.current) clearTimeout(timer.current)
    try {
      await api.entities.remove(id)
      ws.removeEntity(id)
    } catch (err) {
      ui.toast(errorMessage(err), 'error')
    }
  }

  const pickPortrait = async () => {
    try {
      const [asset] = await api.assets.pick(id, 'portrait')
      if (!asset) return
      const fresh = await api.entities.get(id)
      if (fresh) {
        setEntity((e) => (e ? { ...e, portrait: fresh.portrait, portraitAssetId: fresh.portraitAssetId } : e))
        ws.upsertEntity(fresh)
      }
    } catch (err) {
      ui.toast(errorMessage(err), 'error')
    }
  }

  const removePortrait = async () => {
    if (!entity.portraitAssetId) return
    await api.assets.remove(entity.portraitAssetId)
    setEntity((e) => (e ? { ...e, portrait: null, portraitAssetId: null } : e))
    ws.patchEntity(id, { portrait: null })
  }

  return (
    <div className="editor-layout">
      <div className="editor-main">
        <header className="entity-header" style={{ borderTopColor: look.color }}>
          <div className="portrait" onClick={pickPortrait} title="Changer le portrait" style={{ borderColor: look.color }}>
            {entity.portrait ? <img src={assetUrl(entity.portrait)} alt="" /> : <span className="portrait-placeholder">{look.icon}</span>}
            {entity.portrait && (
              <button
                className="portrait-remove"
                title="Retirer le portrait"
                onClick={(e) => {
                  e.stopPropagation()
                  removePortrait()
                }}
              >
                ×
              </button>
            )}
          </div>
          <div className="entity-header-main">
            <div className="row space">
              <select
                className="type-select"
                value={entity.typeId ?? ''}
                onChange={(e) => changeType(e.target.value || null)}
                style={{ color: look.color }}
                title="Type de la fiche"
              >
                <option value="">📝 Fiche libre</option>
                {state.types.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.icon} {t.name}
                  </option>
                ))}
              </select>
              <div className="row gap">
                <span className={`save-state ${saveState}`}>
                  {saveState === 'saved' ? '✓ Enregistré' : saveState === 'saving' ? 'Enregistrement…' : saveState === 'error' ? '⚠ Erreur' : '…'}
                </span>
                <AiButtons
                  target={{ kind: 'entity', id }}
                  suggest={entity.typeId === 'character' ? 'motivation' : entity.typeId === 'place' ? 'description' : undefined}
                />
                <button className="btn small danger ghost" onClick={remove}>
                  Supprimer
                </button>
              </div>
            </div>
            <input className="entity-name" value={entity.name} onChange={(e) => setName(e.target.value)} placeholder="Nom" />
            <ChipsInput label="Alias" values={entity.aliases} onChange={(aliases) => change({ aliases })} placeholder="Surnom, titre…" />
            <TagInput entityId={id} tagIds={entity.tagIds} onChange={(tagIds) => setEntity((e) => (e ? { ...e, tagIds } : e))} />
            {!entity.typeId && (
              <div className="free-hint">
                Fiche libre : écris librement. Quand tu sauras ce que c'est, choisis un type ci-dessus — tous les liens seront conservés.
              </div>
            )}
          </div>
        </header>

        <StateAtDate entity={entity} type={type} />
        {entity.typeId === 'event' && (
          <div className="row gap event-actions">
            <button className="btn small" onClick={() => ws.show({ kind: 'timeline', focusId: id })}>
              ⏳ Voir sur la frise
            </button>
          </div>
        )}

        {type && type.fields.length > 0 && (
          <section className="editor-section">
            <FieldsForm
              entityId={id}
              defs={type.fields}
              values={entity.fields}
              onChange={(key, value) => change({ fields: { ...entity.fields, [key]: value } })}
            />
          </section>
        )}

        {entity.typeId === 'language' && (
          <section className="editor-section">
            <LanguageBuilder value={entity.fields._language} onChange={(_language) => change({ fields: { ...entity.fields, _language } })} />
          </section>
        )}

        <Questionnaire typeId={entity.typeId} answers={entity.fields._answers} onChange={(_answers) => change({ fields: { ...entity.fields, _answers } })} />

        <section className="editor-section">
          <RelationsPanel entityId={id} isCharacter={entity.typeId === 'character'} />
        </section>

        <section className="editor-section">
          <h3 className="section-title">Notes</h3>
          <RichEditor value={entity.content} onChange={onContent} />
        </section>

        <section className="editor-section">
          <Gallery entityId={id} assets={entity.gallery} onChange={(gallery) => setEntity((e) => (e ? { ...e, gallery } : e))} />
        </section>
      </div>
      <Backlinks id={id} />
    </div>
  )
}

function ChipsInput({
  label,
  values,
  onChange,
  placeholder
}: {
  label: string
  values: string[]
  onChange: (v: string[]) => void
  placeholder?: string
}) {
  const [draft, setDraft] = useState('')
  const add = () => {
    const v = draft.trim()
    if (v && !values.includes(v)) onChange([...values, v])
    setDraft('')
  }
  return (
    <div className="chips-row">
      <span className="chips-label">{label}</span>
      <div className="chips">
        {values.map((v) => (
          <span key={v} className="chip">
            {v}
            <button className="chip-x" onClick={() => onChange(values.filter((x) => x !== v))}>
              ×
            </button>
          </span>
        ))}
        <input
          className="chip-input"
          value={draft}
          placeholder={placeholder}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={add}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',') {
              e.preventDefault()
              add()
            }
            if (e.key === 'Backspace' && !draft && values.length) onChange(values.slice(0, -1))
          }}
        />
      </div>
    </div>
  )
}

function Backlinks({ id }: { id: string }) {
  const state = useWorkspace()
  const [links, setLinks] = useState<Backlink[] | null>(null)

  // Recharge quand une fiche est enregistrée (la liste des fiches change).
  useEffect(() => {
    const t = setTimeout(() => {
      api.entities
        .backlinks(id)
        .then(setLinks)
        .catch(() => setLinks([]))
    }, 150)
    return () => clearTimeout(t)
  }, [id, state.entities, state.story])

  const grouped = useMemo(() => {
    const text = (links ?? []).filter((l) => l.via === 'text')
    const fields = (links ?? []).filter((l) => l.via === 'field')
    return { text, fields }
  }, [links])

  return (
    <aside className="backlinks">
      <h3 className="section-title">Mentionnée dans</h3>
      {links && grouped.text.length === 0 && <p className="muted small">Aucune fiche ni scène ne mentionne celle-ci. Tape @ dans un texte pour créer un lien.</p>}
      {grouped.text.map((l, i) => (
        <BacklinkItem key={`${l.sourceId}-${i}`} l={l} />
      ))}
      {grouped.fields.length > 0 && (
        <>
          <h3 className="section-title">Référencée par</h3>
          {grouped.fields.map((l, i) => (
            <BacklinkItem key={`${l.sourceId}-f${i}`} l={l} />
          ))}
        </>
      )}
    </aside>
  )
}

function BacklinkItem({ l }: { l: Backlink }) {
  const state = useWorkspace()
  if (l.sourceKind === 'story') {
    const n = state.storyById.get(l.sourceId)
    return (
      <button className="backlink story" onClick={() => ws.openStory(l.sourceId)}>
        <div className="backlink-title">
          {STORY_KIND_ICON[(n?.kind ?? l.sourceTypeId ?? 'scene') as StoryKind]} {n?.title ?? l.sourceName}
        </div>
        <div className="backlink-excerpt">{l.excerpt}</div>
      </button>
    )
  }
  const source = state.entityById.get(l.sourceId)
  const look = typeLook(state, source?.typeId ?? l.sourceTypeId)
  return (
    <button className="backlink" onClick={() => ws.openEntity(l.sourceId)}>
      <div className="backlink-title">
        {look.icon} {source?.name ?? l.sourceName}
      </div>
      <div className="backlink-excerpt">{l.excerpt}</div>
    </button>
  )
}
