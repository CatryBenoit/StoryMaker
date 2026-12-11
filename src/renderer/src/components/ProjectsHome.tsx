import { useCallback, useEffect, useState } from 'react'
import type { ImportResult, ProjectInfo } from '@shared/types'
import { api, errorMessage } from '../api'
import { openProject } from '../actions'
import { ui } from './Dialogs'

const dateFmt = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' })

export function ProjectsHome() {
  const [projects, setProjects] = useState<ProjectInfo[] | null>(null)
  const [editing, setEditing] = useState<ProjectInfo | 'new' | null>(null)

  const refresh = useCallback(async () => {
    try {
      setProjects(await api.projects.list())
    } catch (err) {
      ui.toast(errorMessage(err), 'error')
    }
  }, [])

  useEffect(() => {
    refresh()
  }, [refresh])

  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn()
    } catch (err) {
      ui.toast(errorMessage(err), 'error')
    }
    refresh()
  }

  const handleImport = (first: () => Promise<ImportResult>) =>
    run(async () => {
      let res = await first()
      if (res.status === 'conflict') {
        const choice = await ui.choose(
          'Ce projet existe déjà',
          <p>
            Le projet <b>{res.existingName}</b> est déjà sur cet ordinateur. Que veux-tu faire de la sauvegarde{' '}
            <b>{res.importedName}</b> ?
          </p>,
          [
            { label: 'Annuler', value: 'cancel' },
            { label: 'Importer une copie', value: 'copy', primary: true },
            { label: 'Remplacer le projet actuel', value: 'replace', danger: true }
          ]
        )
        if (choice !== 'copy' && choice !== 'replace') return
        if (
          choice === 'replace' &&
          !(await ui.confirm(
            'Remplacer le projet ?',
            `La version actuelle de « ${res.existingName} » sera mise à la corbeille et remplacée par la sauvegarde.`,
            'Remplacer',
            true
          ))
        )
          return
        res = await api.projects.resolveImport(res.file, choice)
      }
      if (res.status === 'ok') ui.toast(`Projet « ${res.project.name} » importé`)
    })

  return (
    <div className="home">
      <header className="home-header">
        <div>
          <h1>StoryMaker</h1>
          <p className="muted">Tes univers, tes histoires.</p>
        </div>
        <div className="row gap">
          <button className="btn" onClick={() => handleImport(() => api.projects.importFrom())}>
            ⬇ Importer un .storymaker
          </button>
          <button className="btn primary" onClick={() => setEditing('new')}>
            + Nouveau projet
          </button>
        </div>
      </header>

      {projects && projects.length === 0 && (
        <div className="empty-state">
          <div className="big-icon">🌍</div>
          <h2>Aucun projet pour l'instant</h2>
          <p className="muted">Crée ton premier univers, ou importe une sauvegarde venant d'un autre ordinateur.</p>
          <button className="btn primary" onClick={() => setEditing('new')}>
            Créer un projet
          </button>
        </div>
      )}

      <div className="project-grid">
        {projects?.map((p) => (
          <div key={p.id} className="project-card" onDoubleClick={() => openProject(p)}>
            <div className="project-card-body" onClick={() => openProject(p)} role="button">
              <h3>{p.name}</h3>
              {p.description && <p className="muted clamp">{p.description}</p>}
              <div className="project-meta">
                <span>{p.entityCount} fiche{p.entityCount > 1 ? 's' : ''}</span>
                <span>Modifié le {dateFmt.format(p.updatedAt)}</span>
              </div>
            </div>
            <div className="project-actions">
              <button className="btn small primary" onClick={() => openProject(p)}>
                Ouvrir
              </button>
              <button className="btn small" onClick={() => setEditing(p)}>
                Modifier
              </button>
              <button className="btn small" onClick={() => run(() => api.projects.duplicate(p.id))}>
                Dupliquer
              </button>
              <button
                className="btn small"
                onClick={() =>
                  run(async () => {
                    const file = await api.projects.exportTo(p.id)
                    if (file) ui.toast(`Exporté vers ${file}`)
                  })
                }
              >
                ⬆ Exporter
              </button>
              <button
                className="btn small danger ghost"
                onClick={async () => {
                  const ok = await ui.confirm(
                    'Supprimer le projet ?',
                    `« ${p.name} » sera déplacé dans la corbeille de l'ordinateur. Tu pourras l'y récupérer tant qu'elle n'est pas vidée.`,
                    'Mettre à la corbeille',
                    true
                  )
                  if (ok) run(() => api.projects.trash(p.id))
                }}
              >
                Supprimer
              </button>
            </div>
          </div>
        ))}
      </div>

      {editing && (
        <ProjectForm
          project={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={async (p, isNew) => {
            setEditing(null)
            await refresh()
            if (isNew) openProject(p)
          }}
        />
      )}
    </div>
  )
}

function ProjectForm({
  project,
  onClose,
  onSaved
}: {
  project: ProjectInfo | null
  onClose: () => void
  onSaved: (p: ProjectInfo, isNew: boolean) => void
}) {
  const [name, setName] = useState(project?.name ?? '')
  const [description, setDescription] = useState(project?.description ?? '')

  const submit = async () => {
    if (!name.trim()) return
    try {
      const p = project
        ? await api.projects.update(project.id, name, description)
        : await api.projects.create(name, description)
      onSaved(p, !project)
    } catch (err) {
      ui.toast(errorMessage(err), 'error')
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="modal"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
        onKeyDown={(e) => e.key === 'Escape' && onClose()}
      >
        <h3>{project ? 'Modifier le projet' : 'Nouveau projet'}</h3>
        <label className="field">
          <span>Nom</span>
          <input className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Les Chroniques de…" />
        </label>
        <label className="field">
          <span>Description</span>
          <textarea className="input" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
        </label>
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose}>
            Annuler
          </button>
          <button type="submit" className="btn primary" disabled={!name.trim()}>
            {project ? 'Enregistrer' : 'Créer'}
          </button>
        </div>
      </form>
    </div>
  )
}
