// Who is working on a data folder, across processes (issue #45): missions and operations hold it together, a move needs it alone. SQLite's own locks on an empty
// database (`activity.lock`): the system releases them when a process dies, so nothing stale can remain.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

export const ACTIVITY = 'activity.lock'
function lock(dir, wait, statements, refusal) {
  const db = new DatabaseSync(join(dir, ACTIVITY))
  try {
    db.exec(`PRAGMA busy_timeout = ${Number(wait)}`)
    for (const s of statements) db.prepare(s).all()
  } catch (error) {
    db.close()
    if (/busy|locked/i.test(String(/** @type {any} */ (error).message))) throw new Error(refusal)
    throw error
  }
  return () => db.close()
}

/** Share the folder while working in it; the returned function lets it go. A folder that does not exist yet has nothing to move. */
export const hold = (dir, { wait = 2000 } = {}) => existsSync(dir)
  ? lock(dir, wait, ['BEGIN', 'SELECT COUNT(*) FROM sqlite_master'], 'the data of this project is being moved: try again when it is done')
  : () => {}

/** Run `action` with the folder to oneself: refused while a mission or another operation holds it, and none can start until it ends. */
export function alone(dir, action, { wait = 3000, refusal = 'move: a mission or another operation is working on this data; stop it first' } = {}) {
  const release = lock(dir, wait, ['BEGIN EXCLUSIVE'], refusal)
  try { return action() } finally { release() }
}
