import { contextBridge, ipcRenderer, webUtils } from 'electron'

// Pont minimal : l'interface ne peut appeler que les méthodes « groupe:méthode »
// enregistrées par le processus principal.
const GROUPS = ['projects', 'types', 'entities', 'relations', 'calendar', 'timeline', 'story', 'tools', 'tags', 'search', 'assets'] as const

contextBridge.exposeInMainWorld('storyBridge', {
  invoke: (group: string, method: string, args: unknown[]) => {
    if (!(GROUPS as readonly string[]).includes(group) || !/^\w+$/.test(method)) {
      return Promise.reject(new Error(`Appel refusé : ${group}:${method}`))
    }
    return ipcRenderer.invoke(`${group}:${method}`, ...args)
  },
  /** Chemin d'un fichier déposé par glisser-déposer. */
  pathForFile: (file: File) => webUtils.getPathForFile(file)
})
