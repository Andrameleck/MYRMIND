// Login copies that older versions left in the client homes (issue #131). They are the user's data: listed by name and size
// only, set aside only on request, never deleted. Their content is never shown nor journaled.
import { chmodSync, constants, copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { home } from './storage.mjs'
import { LOGIN_FILE, LOAN_MARK, recover } from '../adapters/login-loan.mjs'

/** At start: the lent copies an interrupted call left are taken back. `accesses`: those declared, for the login folder of a mark that names none. */
export function recoverLoans(accesses = []) {
  const fallback = join(homedir(), '.local', 'share', 'myrmind', 'claude-config')
  const dirs = [...new Set(accesses.filter(a => a.backend === 'claude').map(a => a.loginDir ?? fallback))]
  return recover({ loginDirs: dirs, tmp: tmpdir() })
}

const root = () => join(home(), 'clients')
const asideRoot = () => join(home(), 'set-aside')

/** @returns {{id: string, project: string, agent: string, size: number, modified: string}[]} */
export function legacyCopies() {
  const found = []
  if (!existsSync(root())) return found
  for (const project of readdirSync(root())) {
    const base = join(root(), project)
    let agents = []
    try { agents = readdirSync(base) } catch { continue }
    for (const agent of agents) {
      const file = join(base, agent, 'config', LOGIN_FILE)
      let s
      try { if (!lstatSync(join(base, agent, 'config')).isDirectory()) continue; s = lstatSync(file) } catch { continue }   // a link a client left is never followed
      if (!s.isFile() || existsSync(join(base, agent, 'config', LOAN_MARK))) continue
      found.push({ id: `${project}/${agent}`, project, agent, size: s.size, modified: s.mtime.toISOString() })
    }
  }
  return found
}

/** Takes one copy out of the client home: it is first saved in a private folder, the saved copy is checked, and only then is the
 *  original removed. Only a copy listed by legacyCopies. */
export function setAside(id) {
  const copy = legacyCopies().find(c => c.id === id)
  if (!copy) throw new Error(`no login copy to set aside for ${id}`)
  const from = join(root(), copy.project, copy.agent, 'config', LOGIN_FILE)
  const dir = join(asideRoot(), copy.project, copy.agent)
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const to = join(dir, `${LOGIN_FILE}.${Date.now()}`)
  copyFileSync(from, to, constants.COPYFILE_EXCL); chmodSync(to, 0o600)
  if (!readFileSync(to).equals(readFileSync(from))) { rmSync(to, { force: true }); throw new Error('the saved copy differs from the original: nothing was removed') }
  rmSync(from)
  return { id, to }
}
