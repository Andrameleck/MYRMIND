// Login copies that older versions left in the client homes (issue #131). They are the user's data: listed by name and size
// only (never read), set aside only on request, never deleted.
import { chmodSync, existsSync, mkdirSync, readdirSync, renameSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { home } from './storage.mjs'
import { LOGIN_FILE, LOAN_MARK } from '../adapters/login-loan.mjs'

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
      if (!existsSync(file) || existsSync(join(base, agent, 'config', LOAN_MARK))) continue
      const s = statSync(file)
      found.push({ id: `${project}/${agent}`, project, agent, size: s.size, modified: s.mtime.toISOString() })
    }
  }
  return found
}

/** Moves one copy out of the client home into a private folder; the content is not read. Only a copy listed by legacyCopies. */
export function setAside(id) {
  const copy = legacyCopies().find(c => c.id === id)
  if (!copy) throw new Error(`no login copy to set aside for ${id}`)
  const from = join(root(), copy.project, copy.agent, 'config', LOGIN_FILE)
  const dir = join(asideRoot(), copy.project, copy.agent)
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const to = join(dir, `${LOGIN_FILE}.${Date.now()}`)
  if (relative(root(), to).split(sep)[0] !== '..') throw new Error('refused: the destination is inside the client homes')
  renameSync(from, to); chmodSync(to, 0o600)
  return { id, to }
}
