import type { EntityType, ProjectInfo } from '@shared/types'
import { api, errorMessage } from './api'
import { ui } from './components/Dialogs'
import { ws } from './state'

export async function openProject(p: ProjectInfo): Promise<void> {
  try {
    const info = await api.projects.open(p.id)
    await ws.load(info)
  } catch (err) {
    ui.toast(errorMessage(err), 'error')
  }
}

export async function closeProject(): Promise<void> {
  await api.projects.close()
  ws.reset()
}

/** Crée une fiche et l'ouvre. */
export async function createEntity(typeId: string | null, name: string): Promise<string | null> {
  try {
    const e = await api.entities.create(typeId, name)
    ws.upsertEntity(e)
    ws.openEntity(e.id)
    return e.id
  } catch (err) {
    ui.toast(errorMessage(err), 'error')
    return null
  }
}

/** Demande un nom puis crée une fiche du type donné. */
export async function promptNewEntity(type: EntityType | null): Promise<void> {
  const name = await ui.prompt(type ? `Nouvelle fiche : ${type.name}` : 'Nouvelle fiche libre', '', 'Nom')
  if (name) await createEntity(type?.id ?? null, name)
}

export async function exportCurrentProject(): Promise<void> {
  const p = ws.get().project
  if (!p) return
  try {
    const file = await api.projects.exportTo(p.id)
    if (file) ui.toast(`Exporté vers ${file}`)
  } catch (err) {
    ui.toast(errorMessage(err), 'error')
  }
}
