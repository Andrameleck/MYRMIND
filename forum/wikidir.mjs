// The wiki of the conversation: where the extension says it is, inside the memory the user authorised for the project.
// MYRMIND_STORE is that memory's folder (in the project, with consent, or outside it); without it nothing is written.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { locked } from './lock.mjs'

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

/** The raw discussions of the forum (threads, per-member state): private, inside the authorised memory. Like scratch/, they
 *  stay in <project>/.forum only for engines run by hand, without the extension. */
export const forumDir = project => process.env.MYRMIND_STORE ? join(process.env.MYRMIND_STORE, 'forum') : join(project, '.forum')

// ---- The wiki through MYRMIND: an agent reads and writes pages by these two operations, whatever the place of the memory,
// so that no agent needs permission to write outside the project, and MYRMIND checks what is written.
const PAGE = /^[\p{L}\p{N}_-][\p{L}\p{N}_.-]*\.md$/u
const MAX_PAGE = 20000
const SECRET = /sk-[A-Za-z0-9_-]{16,}|BEGIN [A-Z ]*PRIVATE KEY|\b(api[_-]?key|secret|password|passwd|token|authorization)\b\s*[:=]\s*\S{8,}|eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}/i
const inline = t => String(t).replace(/\s+/g, ' ').trim()

function folderOf(project) {
  const found = wikiDir(project)
  if (!found) throw new Error('no wiki is open for this conversation')
  mkdirSync(found.folder, { recursive: true })
  return found.folder
}
const pageOf = (folder, name) => {
  if (typeof name !== 'string' || !PAGE.test(name)) throw new Error('page: a file name like "decisions.md" (letters, digits, - _ .), no folder')
  return join(folder, name)
}
export function wikiRead(project, name) {
  const folder = folderOf(project)
  const file = pageOf(folder, name)
  return existsSync(file) ? readFileSync(file, 'utf8') : ''
}
/** mode: 'replace' (default) or 'append'. The page is listed in index.md and dated in log.md by the program. */
export function wikiWrite(project, name, text, mode = 'replace', who = 'agent') {
  const folder = folderOf(project)
  const file = pageOf(folder, name)
  if (typeof text !== 'string' || !text.trim()) throw new Error('text: required')
  if (text.length > MAX_PAGE) throw new Error(`text: at most ${MAX_PAGE} characters per call; split the page`)
  if (SECRET.test(text)) throw new Error('text: it looks like it holds a secret (key, token, password); the wiki never keeps one')
  if (!['replace', 'append'].includes(mode)) throw new Error('mode: replace or append')
  const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ')
  locked(join(folder, 'index.md'), () => {
    if (mode === 'append' && existsSync(file)) appendFileSync(file, `\n${text.trimEnd()}\n`)
    else writeFileSync(file, `${text.trimEnd()}\n`)
    if (name !== 'index.md' && name !== 'log.md') {
      const index = join(folder, 'index.md')
      const listed = existsSync(index) ? readFileSync(index, 'utf8') : '# Index\n'
      const title = /^#\s+(.+)$/m.exec(text)?.[1]?.replace(/[[\]]/g, '') ?? name.slice(0, -3)
      if (!listed.includes(`](${name})`)) writeFileSync(index, `${listed.trimEnd()}\n- [${title}](${name})\n`)
      appendFileSync(join(folder, 'log.md'), `- ${stamp} ${name}: ${inline(text).slice(0, 160)} (${who})\n`)
    }
  })
  return `${name} ${mode === 'append' ? 'appended' : 'written'}`
}
