// Read-only fingerprint of the user's MYRMIND data, taken before and after an installation: one line per file, `sha256  path`. Nothing is opened for writing.
// The clients' own homes (codex-home, clients/) are left out: they are the providers' files and hold logins.
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { home } from '../app/storage.mjs'

const roots = [home(), join(homedir(), '.config', 'myrmind'), join(homedir(), '.config', 'curia'),
  ...['.vscode-server/data', '.config/Code'].map(d => join(homedir(), d, 'User', 'globalStorage', 'andrameleck.curia'))]
// The data of the projects the registry knows, inside them.
try { for (const p of Object.values(JSON.parse(readFileSync(join(home(), 'projects.json'), 'utf8')).projects)) if (p.path) roots.push(join(p.path, '.myrmind')) } catch {}

function walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (['codex-home', 'clients', 'node_modules', 'engine'].includes(e.name)) continue
    const p = join(dir, e.name)
    if (e.isDirectory()) walk(p)
    else if (e.isFile()) console.log(`${createHash('sha256').update(readFileSync(p)).digest('hex')}  ${p}`)
  }
}
for (const r of roots) if (existsSync(r)) walk(r)
