// Compile les tests avec esbuild puis les exécute avec le Node intégré à Electron
// (nécessaire car better-sqlite3 est compilé pour Electron).
import { build } from 'esbuild'
import { spawnSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const tests = readdirSync(resolve(root, 'tests')).filter((f) => f.endsWith('.test.ts'))
await build({
  entryPoints: tests.map((t) => resolve(root, 'tests', t)),
  outdir: resolve(root, 'out/tests'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  external: ['better-sqlite3', 'adm-zip'],
  alias: { '@shared': resolve(root, 'src/shared') },
  logLevel: 'warning'
})
const electron = createRequire(import.meta.url)('electron')
const files = tests.map((t) => resolve(root, 'out/tests', t.replace(/\.ts$/, '.js')))
const res = spawnSync(electron, ['--test', ...files], {
  stdio: 'inherit',
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', NODE_PATH: resolve(root, 'node_modules') }
})
process.exit(res.status ?? 1)
