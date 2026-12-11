import AdmZip from 'adm-zip'
import { randomUUID } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ImportMode, ImportResult, ProjectInfo } from '@shared/types'
import { SCHEMA_VERSION } from './schema'
import { ProjectStore } from './store'

/** Version du format de fichier `.storymaker`. */
export const ARCHIVE_FORMAT = 1
export const ARCHIVE_EXTENSION = 'storymaker'

interface Manifest {
  format: number
  schema: number
  projectId: string
  name: string
  exportedAt: number
  app: string
}

const SAFE_ASSET = /^[\w.-]+$/

/**
 * Gère la liste des projets présents sur l'ordinateur (un dossier par projet)
 * ainsi que l'export / import des fichiers `.storymaker`.
 */
export class ProjectManager {
  private current: ProjectStore | null = null
  private currentId: string | null = null

  constructor(
    readonly root: string,
    private readonly trashDir: (path: string) => Promise<void> = async (p) => rmSync(p, { recursive: true, force: true })
  ) {
    mkdirSync(root, { recursive: true })
  }

  private dirOf(id: string): string {
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error('Identifiant de projet invalide')
    return join(this.root, id)
  }

  get store(): ProjectStore {
    if (!this.current) throw new Error("Aucun projet n'est ouvert")
    return this.current
  }

  get openId(): string | null {
    return this.currentId
  }

  private info(store: ProjectStore, id: string): ProjectInfo {
    return {
      id,
      name: store.getMeta('name') ?? 'Projet sans nom',
      description: store.getMeta('description') ?? '',
      createdAt: Number(store.getMeta('created_at') ?? 0),
      updatedAt: Number(store.getMeta('updated_at') ?? 0),
      entityCount: store.countEntities()
    }
  }

  /** Exécute `fn` sur le projet, en l'ouvrant temporairement s'il n'est pas déjà ouvert. */
  private withStore<T>(id: string, fn: (s: ProjectStore) => T): T {
    if (this.currentId === id && this.current) return fn(this.current)
    const s = new ProjectStore(this.dirOf(id))
    try {
      return fn(s)
    } finally {
      s.close()
    }
  }

  list(): ProjectInfo[] {
    const out: ProjectInfo[] = []
    for (const name of readdirSync(this.root)) {
      const dir = join(this.root, name)
      if (!existsSync(join(dir, 'project.db'))) continue
      try {
        out.push(this.withStore(name, (s) => this.info(s, name)))
      } catch (err) {
        console.error(`Projet illisible : ${dir}`, err)
      }
    }
    return out.sort((a, b) => b.updatedAt - a.updatedAt)
  }

  create(name: string, description = ''): ProjectInfo {
    const id = randomUUID()
    const dir = this.dirOf(id)
    mkdirSync(dir, { recursive: true })
    const s = new ProjectStore(dir)
    const t = String(Date.now())
    s.setMeta('id', id)
    s.setMeta('name', name.trim() || 'Nouveau projet')
    s.setMeta('description', description)
    s.setMeta('created_at', t)
    s.setMeta('updated_at', t)
    const info = this.info(s, id)
    s.close()
    return info
  }

  open(id: string): ProjectInfo {
    this.close()
    this.current = new ProjectStore(this.dirOf(id))
    this.currentId = id
    return this.info(this.current, id)
  }

  close(): void {
    this.current?.close()
    this.current = null
    this.currentId = null
  }

  update(id: string, name: string, description: string): ProjectInfo {
    return this.withStore(id, (s) => {
      s.setMeta('name', name.trim() || 'Projet sans nom')
      s.setMeta('description', description)
      s.touch()
      return this.info(s, id)
    })
  }

  /** Copie la base dans un fichier autonome (sans fichiers WAL), même si le projet est ouvert. */
  private snapshotDb(id: string, target: string): void {
    rmSync(target, { force: true })
    this.withStore(id, (s) => s.db.prepare('VACUUM INTO ?').run(target))
  }

  duplicate(id: string): ProjectInfo {
    const newId = randomUUID()
    const dir = this.dirOf(newId)
    mkdirSync(dir, { recursive: true })
    this.snapshotDb(id, join(dir, 'project.db'))
    const assets = join(this.dirOf(id), 'assets')
    if (existsSync(assets)) cpSync(assets, join(dir, 'assets'), { recursive: true })
    const s = new ProjectStore(dir)
    s.setMeta('id', newId)
    s.setMeta('name', `${s.getMeta('name') ?? 'Projet'} (copie)`)
    s.touch()
    const info = this.info(s, newId)
    s.close()
    return info
  }

  async trash(id: string): Promise<void> {
    if (this.currentId === id) this.close()
    await this.trashDir(this.dirOf(id))
  }

  // ───────────── Fichier .storymaker ─────────────

  exportTo(id: string, file: string): void {
    const tmp = join(tmpdir(), `storymaker-${randomUUID()}.db`)
    try {
      this.snapshotDb(id, tmp)
      const name = this.withStore(id, (s) => s.getMeta('name') ?? 'Projet')
      const manifest: Manifest = {
        format: ARCHIVE_FORMAT,
        schema: SCHEMA_VERSION,
        projectId: id,
        name,
        exportedAt: Date.now(),
        app: 'StoryMaker'
      }
      const zip = new AdmZip()
      zip.addFile('manifest.json', Buffer.from(JSON.stringify(manifest, null, 2)))
      zip.addLocalFile(tmp, '', 'project.db')
      const assets = join(this.dirOf(id), 'assets')
      if (existsSync(assets)) {
        for (const f of readdirSync(assets)) if (SAFE_ASSET.test(f)) zip.addLocalFile(join(assets, f), 'assets')
      }
      zip.writeZip(file)
    } finally {
      rmSync(tmp, { force: true })
    }
  }

  private readArchive(file: string): { zip: AdmZip; manifest: Manifest } {
    let zip: AdmZip
    try {
      zip = new AdmZip(file)
    } catch {
      throw new Error("Ce fichier n'est pas une sauvegarde StoryMaker valide.")
    }
    const entry = zip.getEntry('manifest.json')
    if (!entry || !zip.getEntry('project.db')) throw new Error("Ce fichier n'est pas une sauvegarde StoryMaker valide.")
    let manifest: Manifest
    try {
      manifest = JSON.parse(entry.getData().toString('utf8')) as Manifest
    } catch {
      throw new Error('Le manifeste de la sauvegarde est illisible.')
    }
    if (manifest.format > ARCHIVE_FORMAT) {
      throw new Error('Cette sauvegarde vient d’une version plus récente de StoryMaker. Mets le logiciel à jour pour l’importer.')
    }
    if (typeof manifest.projectId !== 'string' || !/^[0-9a-f-]{36}$/i.test(manifest.projectId)) {
      throw new Error('Identifiant de projet invalide dans la sauvegarde.')
    }
    return { zip, manifest }
  }

  /** Première étape de l'import : signale un conflit si le projet existe déjà. */
  importFrom(file: string): ImportResult {
    const { manifest } = this.readArchive(file)
    const existing = join(this.root, manifest.projectId, 'project.db')
    if (existsSync(existing)) {
      const existingName = this.withStore(manifest.projectId, (s) => s.getMeta('name') ?? 'Projet')
      return { status: 'conflict', file, projectId: manifest.projectId, existingName, importedName: manifest.name }
    }
    return this.extract(file, manifest.projectId, false)
  }

  /** Deuxième étape en cas de conflit : remplacer le projet existant ou importer une copie. */
  async resolveImport(file: string, mode: ImportMode): Promise<ImportResult> {
    const { manifest } = this.readArchive(file)
    if (mode === 'replace') {
      if (this.currentId === manifest.projectId) this.close()
      // On extrait d'abord à côté, puis on remplace : l'ancien projet n'est perdu que si l'import réussit.
      const staging = randomUUID()
      const result = this.extract(file, staging, false, manifest.projectId)
      await this.trashDir(this.dirOf(manifest.projectId))
      cpSync(this.dirOf(staging), this.dirOf(manifest.projectId), { recursive: true })
      rmSync(this.dirOf(staging), { recursive: true, force: true })
      if (result.status !== 'ok') return result
      return { status: 'ok', project: this.withStore(manifest.projectId, (s) => this.info(s, manifest.projectId)) }
    }
    return this.extract(file, randomUUID(), true)
  }

  private extract(file: string, targetId: string, asCopy: boolean, keepId?: string): ImportResult {
    const { zip } = this.readArchive(file)
    const dir = this.dirOf(targetId)
    mkdirSync(join(dir, 'assets'), { recursive: true })
    try {
      writeFileSync(join(dir, 'project.db'), zip.getEntry('project.db')!.getData())
      for (const e of zip.getEntries()) {
        if (e.isDirectory || !e.entryName.startsWith('assets/')) continue
        const name = e.entryName.slice('assets/'.length)
        // On refuse tout chemin qui pourrait sortir du dossier du projet.
        if (!SAFE_ASSET.test(name)) continue
        writeFileSync(join(dir, 'assets', name), e.getData())
      }
      const s = new ProjectStore(dir) // applique les migrations si la sauvegarde est ancienne
      try {
        if (s.getMeta('name') == null) throw new Error('La base de la sauvegarde ne contient pas de projet.')
        s.setMeta('id', keepId ?? targetId)
        if (asCopy) s.setMeta('name', `${s.getMeta('name')} (importé)`)
        return { status: 'ok', project: this.info(s, targetId) }
      } finally {
        s.close()
      }
    } catch (err) {
      rmSync(dir, { recursive: true, force: true })
      throw err
    }
  }
}
