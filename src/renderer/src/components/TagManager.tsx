import { api, errorMessage } from '../api'
import { useWorkspace, ws } from '../state'
import { ui } from './Dialogs'
import { TAG_COLORS } from './TagInput'

export function TagManager({ onClose }: { onClose: () => void }) {
  const state = useWorkspace()

  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn()
      await ws.reloadTags()
      await ws.reloadEntities()
    } catch (err) {
      ui.toast(errorMessage(err), 'error')
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal wide" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
        <h3>Tags</h3>
        {state.tags.length === 0 && <p className="muted">Aucun tag. Ajoute-en depuis une fiche.</p>}
        <div className="tag-manager">
          {state.tags.map((t) => (
            <div key={t.id} className="row gap tag-row">
              <input type="color" value={t.color} onChange={(e) => run(() => api.tags.save({ ...t, color: e.target.value }))} />
              <input
                className="input small grow"
                defaultValue={t.name}
                onBlur={(e) => e.target.value.trim() && e.target.value !== t.name && run(() => api.tags.save({ ...t, name: e.target.value }))}
              />
              <span className="muted small">{state.entities.filter((e) => e.tagIds.includes(t.id)).length} fiches</span>
              <button
                className="btn small danger ghost"
                onClick={async () => {
                  if (await ui.confirm(`Supprimer le tag « ${t.name} » ?`, 'Il sera retiré de toutes les fiches.', 'Supprimer', true))
                    run(() => api.tags.remove(t.id))
                }}
              >
                Supprimer
              </button>
            </div>
          ))}
        </div>
        <div className="dialog-actions">
          <button
            className="btn"
            onClick={async () => {
              const name = await ui.prompt('Nouveau tag')
              if (name) run(() => api.tags.save({ id: '', name, color: TAG_COLORS[state.tags.length % TAG_COLORS.length] }))
            }}
          >
            + Nouveau tag
          </button>
          <button className="btn primary" onClick={onClose}>
            Fermer
          </button>
        </div>
      </div>
    </div>
  )
}
