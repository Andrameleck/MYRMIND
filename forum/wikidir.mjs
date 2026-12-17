// The wiki of the conversation: where the extension says it is, inside the memory the user authorised for the project.
// MYRMIND_STORE is that memory's folder (in the project, with consent, or outside it); without it nothing is written.
import { readFileSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'

/** @returns {{label: string, folder: string} | null} label: how the agents are told to name it; folder: where it is. */
export function wikiDir(project) {
  const store = process.env.MYRMIND_STORE
  if (!store) return null
  let label = ''
  try { label = readFileSync(join(store, 'current'), 'utf8').trim() } catch { return null }
  if (!label) return null
  const root = resolve(store, 'wiki') + sep
  const folder = resolve(project, label)
  return folder.startsWith(root) && /^[a-z0-9-]+$/i.test(folder.slice(root.length)) ? { label, folder } : null
}

/** The scratch folder of the engines (tickets, specs, hive state, lessons): inside the authorised memory, never beside it.
 *  Without MYRMIND_STORE (the engines run by hand, outside the extension) it stays where it always was. */
export const scratchDir = project => process.env.MYRMIND_STORE ? join(process.env.MYRMIND_STORE, 'scratch') : join(project, '.scratch')
