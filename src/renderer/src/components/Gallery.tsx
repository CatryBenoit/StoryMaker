import { useState } from 'react'
import type { Asset } from '@shared/types'
import { api, assetUrl, errorMessage, pathForFile } from '../api'
import { ui } from './Dialogs'

/** Galerie d'ambiance (moodboard) : glisser-déposer pour ajouter, faire glisser pour réordonner. */
export function Gallery({ entityId, assets, onChange }: { entityId: string; assets: Asset[]; onChange: (a: Asset[]) => void }) {
  const [dropping, setDropping] = useState(false)
  const [dragId, setDragId] = useState<string | null>(null)
  const [viewer, setViewer] = useState<Asset | null>(null)

  const add = async (fn: () => Promise<Asset[]>) => {
    try {
      const added = await fn()
      if (added.length) onChange([...assets, ...added])
    } catch (err) {
      ui.toast(errorMessage(err), 'error')
    }
  }

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault()
    setDropping(false)
    if (dragId) return
    const paths = [...e.dataTransfer.files].map(pathForFile).filter(Boolean)
    if (paths.length) add(() => api.assets.addFromPaths(entityId, 'gallery', paths))
  }

  const moveBefore = (targetId: string) => {
    if (!dragId || dragId === targetId) return
    const list = assets.filter((a) => a.id !== dragId)
    const idx = list.findIndex((a) => a.id === targetId)
    list.splice(idx, 0, assets.find((a) => a.id === dragId)!)
    onChange(list)
    api.assets.reorder(entityId, list.map((a) => a.id))
  }

  return (
    <div
      className={`gallery ${dropping ? 'dropping' : ''}`}
      onDragOver={(e) => {
        e.preventDefault()
        if (!dragId) setDropping(true)
      }}
      onDragLeave={(e) => e.currentTarget === e.target && setDropping(false)}
      onDrop={onDrop}
    >
      <div className="row space">
        <h3 className="section-title">Galerie d'ambiance</h3>
        <button className="btn small" onClick={() => add(() => api.assets.pick(entityId, 'gallery'))}>
          + Ajouter des images
        </button>
      </div>
      {assets.length === 0 ? (
        <div className="gallery-empty">Glisse des images ici (portraits, inspirations, cartes…)</div>
      ) : (
        <div className="gallery-grid">
          {assets.map((a) => (
            <figure
              key={a.id}
              className={`gallery-item ${dragId === a.id ? 'dragging' : ''}`}
              draggable
              onDragStart={() => setDragId(a.id)}
              onDragEnd={() => setDragId(null)}
              onDragOver={(e) => {
                e.preventDefault()
                moveBefore(a.id)
              }}
            >
              <img src={assetUrl(a.file)} alt={a.caption} onClick={() => setViewer(a)} />
              <figcaption>
                <input
                  className="caption-input"
                  defaultValue={a.caption}
                  placeholder="Légende"
                  onBlur={(e) => {
                    if (e.target.value !== a.caption) {
                      api.assets.update(a.id, e.target.value)
                      onChange(assets.map((x) => (x.id === a.id ? { ...x, caption: e.target.value } : x)))
                    }
                  }}
                />
                <button
                  className="chip-x"
                  title="Retirer l'image"
                  onClick={async () => {
                    if (!(await ui.confirm("Retirer l'image ?", undefined, 'Retirer', true))) return
                    await api.assets.remove(a.id)
                    onChange(assets.filter((x) => x.id !== a.id))
                  }}
                >
                  ×
                </button>
              </figcaption>
            </figure>
          ))}
        </div>
      )}
      {viewer && (
        <div className="lightbox" onClick={() => setViewer(null)}>
          <img src={assetUrl(viewer.file)} alt={viewer.caption} />
          {viewer.caption && <div className="lightbox-caption">{viewer.caption}</div>}
        </div>
      )}
    </div>
  )
}
