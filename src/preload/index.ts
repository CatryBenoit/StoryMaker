import { contextBridge, ipcRenderer, webUtils } from 'electron'

// Pont minimal : l'interface ne peut appeler que les méthodes « groupe:méthode »
// enregistrées par le processus principal.
const GROUPS = ['projects', 'types', 'entities', 'relations', 'calendar', 'timeline', 'story', 'tools', 'ai', 'tags', 'search', 'assets'] as const

contextBridge.exposeInMainWorld('storyBridge', {
  invoke: (group: string, method: string, args: unknown[]) => {
    if (!(GROUPS as readonly string[]).includes(group) || !/^\w+$/.test(method)) {
      return Promise.reject(new Error(`Appel refusé : ${group}:${method}`))
    }
    return ipcRenderer.invoke(`${group}:${method}`, ...args)
  },
  /** Chemin d'un fichier déposé par glisser-déposer. */
  pathForFile: (file: File) => webUtils.getPathForFile(file),
  /** Texte de l'assistant IA reçu au fur et à mesure. Renvoie de quoi se désabonner. */
  onAiDelta: (cb: (d: { requestId: string; text: string }) => void) => {
    const listener = (_e: unknown, d: { requestId: string; text: string }) => cb(d)
    ipcRenderer.on('ai:delta', listener)
    return () => {
      ipcRenderer.removeListener('ai:delta', listener)
    }
  }
})
