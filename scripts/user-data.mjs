// Read-only fingerprint of the user's MYRMIND data, taken before and after an installation: one line per file, `sha256  path`, on stdout. The scope (what is read,
// what is not) is said on stderr. Nothing is opened for writing. Anything that can not be read stops the check: a part silently skipped would look unchanged.
import { createHash } from 'node:crypto'
import { lstatSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { home } from '../app/storage.mjs'

const absent = e => e.code === 'ENOENT' || e.code === 'ENOTDIR'
const user = (...p) => join(homedir(), ...p)
const stores = ['.vscode-server/data', '.config/Code'].map(d => user(d, 'User', 'globalStorage', 'andrameleck.curia'))
const roots = [home(), user('.config', 'myrmind'), user('.config', 'curia'), user('.config', 'agent-harness'), ...stores]
// The providers' own homes (they hold logins) and the engine an earlier version installed there: not the user's MYRMIND data.
const excluded = new Set([join(home(), 'codex-home'), join(home(), 'clients'), ...stores.map(s => join(s, 'engine'))])

// The data inside the projects the registry knows. No registry is a new machine; one that can not be read is a failure.
const registry = join(home(), 'projects.json')
try {
  const { projects } = JSON.parse(readFileSync(registry, 'utf8'))
  if (!projects || typeof projects !== 'object') throw new Error('it has no "projects"')
  for (const p of Object.values(projects)) if (p.path) roots.push(join(p.path, '.myrmind'))
} catch (e) {
  if (!absent(e)) { console.error(`user-data: the registry of projects can not be read, so the check is impossible: ${registry}: ${e.message}`); process.exit(1) }
}

let files = 0, links = 0
function walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (excluded.has(p)) continue
    if (e.isDirectory()) walk(p)
    else if (e.isFile()) { files++; console.log(`${createHash('sha256').update(readFileSync(p)).digest('hex')}  ${p}`) }
    else if (e.isSymbolicLink()) links++
  }
}
for (const r of roots) {
  try { if (!lstatSync(r).isSymbolicLink() || statSync(r).isDirectory()) walk(r); console.error(`user-data: read ${r}`) } catch (e) {
    if (!absent(e)) { console.error(`user-data: can not be read: ${r}: ${e.message}`); process.exit(1) }
    console.error(`user-data: absent ${r}`)
  }
}
console.error(`user-data: ${files} files fingerprinted; ${links} symbolic links not followed`)
console.error(`user-data: NOT covered: ${[...excluded].join(', ')}; the state VS Code keeps itself (workspaceState, globalState, secret storage, settings), on this machine or on the client of a remote session; projects the registry does not know`)
