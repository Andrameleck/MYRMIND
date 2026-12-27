// The backups the risk marking points at (issue #130, criterion (c) of #18), and their deletion by the person. An index covers a
// whole activation, so the deletion does too: the copies of that activation and its index, nothing else. Never automatic, never
// by lot. No content of a file is read here, and none, nor any name of file, is journaled.
import { appendFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, rmdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { alone } from './activity.mjs'
import { locate } from './storage.mjs'
import { riskStateOfText } from '../core/backup-risk.mjs'

const stat = path => { try { return lstatSync(path) } catch { return null } }
const folders = dir => { try { return readdirSync(dir, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name) } catch { return [] } }
/** An id used as one path segment: anything that could leave its folder is refused. */
const segment = name => { if (!/^[\w.:@-]+$/.test(name) || /^\.+$/.test(name) || name === '.deleting') throw new Error('backups: not an id'); return name }

const paths = (dir, mission, activation) => ({
  index: join(dir, 'backup-risk', mission, `${activation}.json`),
  copies: join(dir, 'backup', mission, activation),
  staging: join(dir, 'backup', '.deleting', mission, activation),
})

/** The index of an activation, when it says a secret may be there; else null. */
function markedIndex(dir, mission, activation) {
  const { index } = paths(dir, mission, activation)
  if (!stat(index)?.isFile()) return null
  const text = readFileSync(index, 'utf8')
  if (riskStateOfText(text).state !== 'potential-secret-indicator') return null
  const found = JSON.parse(text)
  return found.mission === mission && found.activation === activation ? found : null
}

const namesIn = dir => stat(dir)?.isDirectory() ? readdirSync(dir, { recursive: true, withFileTypes: true }).filter(e => !e.isDirectory()).map(e => join(e.parentPath, e.name).slice(dir.length + 1)) : []

/** The activations marked `potential-secret-indicator`, most recent first. `files`: the names saved, shown to the person, never journaled. */
export function marked(workspace) {
  const dir = /** @type {string | undefined} */ (locate(workspace)?.dir)
  if (!dir || !existsSync(join(dir, 'backup-risk'))) return []
  const out = []
  for (const mission of folders(join(dir, 'backup-risk'))) for (const name of readdirSync(join(dir, 'backup-risk', mission))) {
    if (!name.endsWith('.json')) continue
    const activation = name.slice(0, -5)
    let index
    try { index = markedIndex(dir, segment(mission), segment(activation)) } catch { continue }
    if (!index) continue
    const p = paths(dir, mission, activation)
    out.push({ mission, activation, at: statSync(p.index).mtime.toISOString(), indicators: index.indicators, files: namesIn(p.copies), unfinished: stat(p.staging) !== null })
  }
  return out.sort((a, b) => b.at.localeCompare(a.at))
}

/** Deletes the copies of one marked activation and its index. The data goes first and the index last: whatever fails, the
 *  activation stays listed and the same request finishes the job. Refused while a mission works on this data. */
export function remove(workspace, mission, activation) {
  const dir = /** @type {string | undefined} */ (locate(workspace)?.dir)
  if (!dir || !existsSync(dir)) throw new Error('backups: this project has no data')
  segment(mission); segment(activation)
  return alone(dir, () => {
    const index = markedIndex(dir, mission, activation)
    if (!index) throw new Error('backups: this activation is not marked at risk: nothing was deleted')
    const p = paths(dir, mission, activation)
    for (const at of [join(dir, 'backup'), join(dir, 'backup', mission), p.copies, join(dir, 'backup', '.deleting'), join(dir, 'backup', '.deleting', mission), p.staging]) {
      const s = stat(at)
      if (s && !s.isDirectory()) throw new Error('backups: a folder of the backup is a link or a file: nothing was deleted')
    }
    const journal = outcome => appendFileSync(join(dir, 'backup-risk', 'deletions.jsonl'),
      `${JSON.stringify({ at: new Date().toISOString(), mission, activation, copies: index.files, indicators: index.indicators, outcome })}\n`, { mode: 0o600 })
    journal('requested')
    try {
      if (stat(p.copies)) {
        rmSync(p.staging, { recursive: true, force: true })   // what an earlier, unfinished deletion of this same activation left
        mkdirSync(join(dir, 'backup', '.deleting', mission), { recursive: true, mode: 0o700 })
        renameSync(p.copies, p.staging)                        // at once: the backup is whole or gone from its place, never half
      }
      rmSync(p.staging, { recursive: true, force: true })
      rmSync(p.index)
    } catch (e) {
      const code = /** @type {any} */ (e).code ?? 'error'
      journal(`failed: ${code}`)
      throw new Error(`backups: the deletion is not finished (${code}); what remains is kept and the backup stays listed: ask again to finish it`)
    }
    for (const empty of [join(dir, 'backup', '.deleting', mission), join(dir, 'backup', '.deleting'), join(dir, 'backup', mission), join(dir, 'backup-risk', mission)]) try { rmdirSync(empty) } catch {}
    journal('deleted')
    return { mission, activation }
  }, { refusal: 'backups: a mission or another operation is working on this data; stop it first' })
}
