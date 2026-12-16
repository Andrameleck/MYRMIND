// What a call really changed, compared with what it was allowed to change. This is a check after the fact: it finds and
// quarantines, it does not confine. The copy observed must be the task's own, or changes of others are attributed to it.
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, readlinkSync } from 'node:fs'
import { join } from 'node:path'

export const IGNORED = ['.git', '.myrmind', 'node_modules']

/** @returns {Map<string, string>} path → fingerprint. Links are recorded, never followed. */
export function snapshot(root, ignored = IGNORED) {
  const files = new Map()
  const walk = dir => {
    for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
      if (ignored.includes(entry.name)) continue
      const path = dir ? `${dir}/${entry.name}` : entry.name
      if (entry.isSymbolicLink()) files.set(path, `link:${readlinkSync(join(root, path))}`)
      else if (entry.isDirectory()) walk(path)
      else if (entry.isFile()) files.set(path, createHash('sha256').update(readFileSync(join(root, path))).digest('hex'))
    }
  }
  walk('')
  return files
}

/** @param {Map<string, string>} before @param {Map<string, string>} after */
export function changes(before, after) {
  const created = [...after.keys()].filter(p => !before.has(p)).sort()
  const deleted = [...before.keys()].filter(p => !after.has(p)).sort()
  const modified = [...after.keys()].filter(p => before.has(p) && before.get(p) !== after.get(p)).sort()
  const moved = []
  for (const from of [...deleted]) {
    const at = created.findIndex(to => after.get(to) === before.get(from))
    if (at < 0) continue
    moved.push([from, created[at]])
    created.splice(at, 1)
    deleted.splice(deleted.indexOf(from), 1)
  }
  return { created, modified, deleted, moved }
}

export const touched = c => [...new Set([...(c.created ?? []), ...(c.modified ?? []), ...(c.deleted ?? []), ...(c.moved ?? []).flat()])].sort()
