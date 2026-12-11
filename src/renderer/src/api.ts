import type { StoryApi } from '@shared/types'
import type { AiDelta } from '@shared/ai'

declare global {
  interface Window {
    storyBridge: {
      invoke(group: string, method: string, args: unknown[]): Promise<unknown>
      pathForFile(file: File): string
      onAiDelta(cb: (d: AiDelta) => void): () => void
    }
  }
}

function group<G extends keyof StoryApi>(name: G): StoryApi[G] {
  return new Proxy({} as StoryApi[G], {
    get: (_target, method: string) =>
      (...args: unknown[]) => window.storyBridge.invoke(name, method, args)
  })
}

/** Accès typé aux fonctions du processus principal. */
export const api: StoryApi = {
  projects: group('projects'),
  types: group('types'),
  entities: group('entities'),
  relations: group('relations'),
  calendar: group('calendar'),
  timeline: group('timeline'),
  story: group('story'),
  tools: group('tools'),
  ai: group('ai'),
  tags: group('tags'),
  search: group('search'),
  assets: group('assets')
}

export const assetUrl = (file: string): string => `sm-asset://p/${encodeURIComponent(file)}`

export const pathForFile = (file: File): string => window.storyBridge.pathForFile(file)

/** Message d'erreur lisible (Electron préfixe les erreurs venant du processus principal). */
export function errorMessage(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err)
  return msg.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
}

/** S'abonne au texte de l'assistant IA qui s'écrit. */
export const onAiDelta = (cb: (d: AiDelta) => void): (() => void) => window.storyBridge.onAiDelta(cb)
