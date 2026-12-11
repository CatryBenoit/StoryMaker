import { app, BrowserWindow, dialog, ipcMain, net, protocol, safeStorage, shell } from 'electron'
import { join, basename, dirname } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Calendar } from '@shared/calendar'
import type { AssetKind, EntityPatch, Knowledge, Secret, StoryKind, StoryPatch, Thread, ThreadBeat, EntityType, ImportMode, Relation, RelationType, SavedSearch, SearchQuery, Tag, Track } from '@shared/types'
import type { Question } from '@shared/questionnaires'
import { ARCHIVE_EXTENSION, ProjectManager } from './projects'
import { IMAGE_EXTENSIONS } from './store'
import { AiService, type KeyVault } from './ai'
import type { AiChatTurn, AiSettingsPatch, AiSuggestKind, AiTarget } from '@shared/ai'

// Schéma privé pour afficher les images du projet ouvert : sm-asset://p/<fichier>
protocol.registerSchemesAsPrivileged([
  { scheme: 'sm-asset', privileges: { standard: true, secure: true, supportFetchAPI: true } }
])

let win: BrowserWindow | null = null
let projects: ProjectManager
let ai: AiService

/** La clé API est chiffrée par le trousseau du système quand il existe. */
const vault: KeyVault = {
  secure: () =>
    safeStorage.isEncryptionAvailable() && (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text'),
  encrypt: (plain) =>
    safeStorage.isEncryptionAvailable()
      ? `os:${safeStorage.encryptString(plain).toString('base64')}`
      : `b64:${Buffer.from(plain, 'utf8').toString('base64')}`,
  decrypt: (stored) =>
    stored.startsWith('os:')
      ? safeStorage.decryptString(Buffer.from(stored.slice(3), 'base64'))
      : Buffer.from(stored.replace(/^b64:/, ''), 'base64').toString('utf8')
}

function createWindow(): void {
  win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 960,
    minHeight: 600,
    backgroundColor: '#16171d',
    title: 'StoryMaker',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true
    }
  })

  // Les liens externes s'ouvrent dans le navigateur, pas dans l'application.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) shell.openExternal(url)
    return { action: 'deny' }
  })

  if (process.env.ELECTRON_RENDERER_URL) win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else win.loadFile(join(__dirname, '../renderer/index.html'))
}

type Handler = (...args: never[]) => unknown

/** Enregistre un groupe de méthodes IPC sous la forme « groupe:méthode ». */
function expose(group: string, handlers: Record<string, Handler>): void {
  for (const [name, fn] of Object.entries(handlers)) {
    ipcMain.handle(`${group}:${name}`, async (_e, ...args: unknown[]) => (fn as (...a: unknown[]) => unknown)(...args))
  }
}

function registerIpc(): void {
  const store = () => projects.store

  expose('projects', {
    list: () => projects.list(),
    create: (name: string, description: string) => projects.create(name, description),
    open: (id: string) => projects.open(id),
    close: () => projects.close(),
    update: (id: string, name: string, description: string) => projects.update(id, name, description),
    duplicate: (id: string) => projects.duplicate(id),
    trash: (id: string) => projects.trash(id),
    exportTo: async (id: string) => {
      const name = projects.list().find((p) => p.id === id)?.name ?? 'projet'
      const res = await dialog.showSaveDialog(win!, {
        title: 'Exporter le projet',
        defaultPath: `${name.replace(/[\\/:*?"<>|]/g, '_')}.${ARCHIVE_EXTENSION}`,
        filters: [{ name: 'Sauvegarde StoryMaker', extensions: [ARCHIVE_EXTENSION] }]
      })
      if (res.canceled || !res.filePath) return null
      const file = res.filePath.endsWith(`.${ARCHIVE_EXTENSION}`) ? res.filePath : `${res.filePath}.${ARCHIVE_EXTENSION}`
      projects.exportTo(id, file)
      return file
    },
    importFrom: async () => {
      const res = await dialog.showOpenDialog(win!, {
        title: 'Importer un projet',
        properties: ['openFile'],
        filters: [{ name: 'Sauvegarde StoryMaker', extensions: [ARCHIVE_EXTENSION] }]
      })
      if (res.canceled || !res.filePaths[0]) return { status: 'cancelled' }
      return projects.importFrom(res.filePaths[0])
    },
    resolveImport: (file: string, mode: ImportMode) => projects.resolveImport(file, mode)
  })

  expose('types', {
    list: () => store().listTypes(),
    save: (t: EntityType) => store().saveType(t),
    remove: (id: string) => store().removeType(id)
  })

  expose('entities', {
    list: () => store().listEntities(),
    get: (id: string) => store().getEntity(id),
    create: (typeId: string | null, name: string) => store().createEntity(typeId, name),
    update: (id: string, patch: EntityPatch) => store().updateEntity(id, patch),
    remove: (id: string) => store().removeEntity(id),
    backlinks: (id: string) => store().backlinks(id),
    setTags: (id: string, tagIds: string[]) => store().setEntityTags(id, tagIds),
    lifespans: () => store().lifespans()
  })

  expose('relations', {
    listTypes: () => store().listRelationTypes(),
    saveType: (t: RelationType) => store().saveRelationType(t),
    removeType: (id: string) => store().removeRelationType(id),
    list: (entityId?: string) => store().listRelations(entityId),
    save: (r: Relation) => store().saveRelation(r),
    remove: (id: string) => store().removeRelation(id)
  })

  expose('calendar', {
    get: () => store().calendar(),
    save: (c: Calendar) => store().saveCalendar(c)
  })

  expose('timeline', {
    tracks: () => store().listTracks(),
    saveTrack: (t: Track) => store().saveTrack(t),
    removeTrack: (id: string) => store().removeTrack(id),
    data: () => store().timelineData(),
    issues: () => store().issues()
  })

  const story = () => projects.store.story
  expose('story', {
    tree: () => story().tree(),
    get: (id: string) => story().get(id),
    create: (parentId: string | null, kind: StoryKind, title: string, afterId?: string | null) => story().create(parentId, kind, title, afterId),
    update: (id: string, patch: StoryPatch) => story().update(id, patch),
    move: (id: string, parentId: string | null, index: number) => story().move(id, parentId, index),
    remove: (id: string) => story().remove(id),
    copy: (id: string, parentId: string | null) => story().copy(id, parentId),
    branch: (afterId: string, names: string[]) => story().branch(afterId, names),
    applyTemplate: (parentId: string | null, templateId: string) => story().applyTemplate(parentId, templateId),
    search: (text: string) => story().search(text),
    threads: () => story().threads(),
    saveThread: (t: Thread) => story().saveThread(t),
    removeThread: (id: string) => story().removeThread(id),
    beats: () => story().beats(),
    saveBeat: (b: ThreadBeat) => story().saveBeat(b),
    removeBeat: (id: string) => story().removeBeat(id),
    secrets: () => story().secrets(),
    saveSecret: (s: Secret) => story().saveSecret(s),
    removeSecret: (id: string) => story().removeSecret(id),
    knowledge: () => story().knowledge(),
    saveKnowledge: (k: Knowledge) => story().saveKnowledge(k),
    removeKnowledge: (id: string) => story().removeKnowledge(id),
    issues: () => projects.store.issues().filter((i) => i.storyIds?.length)
  })

  expose('ai', {
    status: () => ai.status(),
    configure: (patch: AiSettingsPatch) => ai.configure(patch),
    test: () => ai.test(),
    models: () => ai.models(),
    ask: (question: string, history: AiChatTurn[], requestId?: string) => ai.ask(store(), question, history, requestId),
    cancel: (requestId: string) => ai.cancel(requestId),
    check: (target: AiTarget) => ai.check(store(), target),
    suggest: (kind: AiSuggestKind, target: AiTarget | null, request: string) => ai.suggest(store(), kind, target, request),
    extract: (text: string) => ai.extract(store(), text)
  })

  expose('tools', {
    questions: () => store().customQuestions(),
    saveQuestions: (typeId: string, list: Question[] | null) => store().saveQuestions(typeId, list)
  })

  expose('tags', {
    list: () => store().listTags(),
    save: (t: Tag) => store().saveTag(t),
    remove: (id: string) => store().removeTag(id)
  })

  expose('search', {
    run: (q: SearchQuery) => store().search(q),
    listSaved: () => store().listSavedSearches(),
    save: (s: SavedSearch) => store().saveSearch(s),
    removeSaved: (id: string) => store().removeSavedSearch(id)
  })

  expose('assets', {
    pick: async (entityId: string, kind: AssetKind) => {
      const res = await dialog.showOpenDialog(win!, {
        title: 'Choisir des images',
        properties: kind === 'gallery' ? ['openFile', 'multiSelections'] : ['openFile'],
        filters: [{ name: 'Images', extensions: IMAGE_EXTENSIONS.map((e) => e.slice(1)) }]
      })
      if (res.canceled) return []
      return store().addAssets(entityId, kind, res.filePaths)
    },
    addFromPaths: (entityId: string, kind: AssetKind, paths: string[]) => store().addAssets(entityId, kind, paths),
    update: (id: string, caption: string) => store().updateAssetCaption(id, caption),
    reorder: (entityId: string, ids: string[]) => store().reorderAssets(entityId, ids),
    remove: (id: string) => store().removeAsset(id)
  })
}

app.whenReady().then(() => {
  // STORYMAKER_DATA_DIR permet d'utiliser un autre dossier de données (tests).
  const dataDir = process.env.STORYMAKER_DATA_DIR || join(app.getPath('userData'), 'projects')
  projects = new ProjectManager(dataDir, (p) => shell.trashItem(p))
  // Réglages de l'assistant IA : à côté des projets, jamais dans un projet (ni dans ses exports).
  const aiFile = process.env.STORYMAKER_DATA_DIR ? join(dirname(dataDir), 'ai-settings.json') : join(app.getPath('userData'), 'ai-settings.json')
  ai = new AiService(aiFile, vault, {
    // STORYMAKER_AI_BASE_URL permet de viser un faux serveur (tests).
    baseURL: process.env.STORYMAKER_AI_BASE_URL || undefined,
    onDelta: (requestId, text) => win?.webContents.send('ai:delta', { requestId, text })
  })

  // Sert uniquement les fichiers du dossier d'images du projet ouvert.
  protocol.handle('sm-asset', (request) => {
    const file = basename(decodeURIComponent(new URL(request.url).pathname))
    if (!projects.openId || !/^[\w.-]+$/.test(file)) return new Response('Not found', { status: 404 })
    return net.fetch(pathToFileURL(join(projects.store.assetsDir, file)).toString())
  })

  registerIpc()
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  projects?.close()
  if (process.platform !== 'darwin') app.quit()
})
