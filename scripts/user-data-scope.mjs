// The scope of the user's-data check, in ONE place: the folders it fingerprints (`roots`) and the sub-folders it leaves out (`excluded`). Used by scripts/user-data.mjs and by the delivery registry
// (which must never be inside, or around, any of these). Changing this list changes what the delivery check covers: that needs an explicit decision.
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { home } from '../app/storage.mjs'

const absent = e => e.code === 'ENOENT' || e.code === 'ENOTDIR'

/** @returns {{roots: string[], excluded: Set<string>}} Throws (with the reason) when the registry of projects exists but can not be read: the scope would then be incomplete. */
export function userDataScope() {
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
    if (!absent(e)) throw new Error(`the registry of projects can not be read, so the check is impossible: ${registry}: ${e.message}`)
  }
  return { roots, excluded }
}
