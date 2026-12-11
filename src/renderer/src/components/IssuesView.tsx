import { useEffect, useState } from 'react'
import type { Issue } from '@shared/types'
import { api, errorMessage } from '../api'
import { useWorkspace, ws } from '../state'
import { ui } from './Dialogs'
import { EntityChip } from './EntityPicker'
import { StoryChip } from './StoryBoards'

/** Liste des incohérences détectées (dates de vie, événements, relations, lieux). */
export function IssuesView() {
  const state = useWorkspace()
  const [issues, setIssues] = useState<Issue[] | null>(null)

  useEffect(() => {
    api.timeline
      .issues()
      .then(setIssues)
      .catch((err) => ui.toast(errorMessage(err), 'error'))
  }, [state.entities, state.relationsVersion, state.calendar, state.story])

  const errors = issues?.filter((i) => i.severity === 'error') ?? []
  const warnings = issues?.filter((i) => i.severity === 'warning') ?? []

  return (
    <div className="issues-view">
      <div className="row space">
        <h1>⚠ Incohérences</h1>
        <button className="btn small" onClick={() => ws.show({ kind: 'timeline' })}>
          ⏳ Voir la frise
        </button>
      </div>
      <p className="muted small">
        Vérifications automatiques : mort avant la naissance, participant mort ou pas encore né, personnage à deux endroits en même temps, événement en
        dehors de l'événement dont il fait partie, relation commencée avant la naissance ou après la mort, parent plus jeune que son enfant ; dans le
        manuscrit : personnage présent dans une scène datée après sa mort, indice jamais résolu, secret utilisé avant d'être appris.
      </p>
      {issues && issues.length === 0 && (
        <div className="empty-state">
          <div className="big-icon">✅</div>
          <h2>Aucune incohérence détectée</h2>
        </div>
      )}
      {[
        ['Erreurs', errors],
        ['Points à vérifier', warnings]
      ].map(([title, list]) =>
        (list as Issue[]).length ? (
          <section key={title as string}>
            <h3 className="section-title">
              {title as string} ({(list as Issue[]).length})
            </h3>
            {(list as Issue[]).map((i) => (
              <div key={i.id} className={`issue-card ${i.severity}`}>
                <div>{i.message}</div>
                <div className="chips">
                  {i.storyIds?.map((id) => (
                    <StoryChip key={id} id={id} />
                  ))}
                  {i.entityIds.map((id) => (
                    <EntityChip key={id} id={id} />
                  ))}
                </div>
              </div>
            ))}
          </section>
        ) : null
      )}
    </div>
  )
}
