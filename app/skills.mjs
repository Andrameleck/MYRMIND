// Agent skills: the bundled ones (vendor/mattpocock-skills) and the user's own, one folder each in ~/.config/myrmind/skills.
// Every agent of every mode sees the catalogue (name and one line) and may ask for the text of a skill, as it asks for a
// file of the project; the clients with tools of their own also find them in their login folder (link), as before.
import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, rmSync, statSync, symlinkSync, unlinkSync } from 'node:fs'
import { basename, dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { userDir } from './keys.mjs'

const NAME = /^[a-z0-9][a-z0-9-]{0,63}$/
export const MAX_TEXT = 20000
const MAX_LISTED = 40
export const customDir = () => join(userDir(), 'skills')
const vendorDir = () => join(dirname(fileURLToPath(import.meta.url)), '..', 'vendor', 'mattpocock-skills')

function describe(dir) {
  const text = readFileSync(join(dir, 'SKILL.md'), 'utf8')
  return (/^description:\s*(.+)$/m.exec(text)?.[1] ?? '').trim().replace(/^(["'])(.*)\1$/, '$2').slice(0, 200)
}

/** The user's own skills. */
export function list() {
  let names = []
  try { names = readdirSync(customDir()).sort() } catch {}
  return names.filter(n => NAME.test(n) && existsSync(join(customDir(), n, 'SKILL.md'))).map(name => ({ name, description: describe(join(customDir(), name)) }))
}

/** name → folder. A skill of the user replaces a bundled one with the same name. */
export function sources() {
  const all = new Map()
  try {
    const plugin = JSON.parse(readFileSync(join(vendorDir(), '.claude-plugin', 'plugin.json'), 'utf8'))
    for (const s of plugin.skills ?? []) if (existsSync(join(vendorDir(), s, 'SKILL.md'))) all.set(basename(s), join(vendorDir(), s))
  } catch {} // not downloaded
  for (const { name } of list()) all.set(name, join(customDir(), name))
  return all
}

export const count = () => { const total = sources().size; const custom = list().length; return { total, included: total - custom, custom } }

const STOP = new Set(['about', 'after', 'agent', 'before', 'build', 'change', 'check', 'class', 'code', 'create', 'every', 'files', 'first', 'which', 'their', 'there', 'these', 'those', 'using', 'where', 'while', 'with', 'would', 'should', 'users', 'wants', 'write', 'task', 'tasks', 'work', 'project', 'needs', 'make', 'when', 'that', 'this', 'from', 'into', 'have', 'user', 'does', 'the', 'and', 'for', 'are', 'any', 'you', 'not', 'its', 'one', 'all', 'can', 'use', 'run', 'new', 'but', 'has', 'was', 'how', 'who'])
const words = text => new Set(String(text).toLowerCase().match(/[a-z][a-z]{2,}/g)?.filter(w => !STOP.has(w)).map(w => w.replace(/s$/, '').slice(0, 6)) ?? [])

/** What an agent is told, only when it bears on what it is asked, because it is paid for in every call: the skills whose name
 *  or purpose shares words with the request (yours with what each is for, the included ones by name), six at most. Nothing
 *  else is mentioned; the text of any skill is one "read" away. */
export function catalogue(query = '') {
  const asked = words(query)
  if (!asked.size) return ''
  const mine = new Set(list().map(s => s.name))
  const scored = [...sources()].map(([name, dir]) => {
    let what = ''
    try { what = describe(dir) } catch {}
    const own = words(`${name.replace(/-/g, ' ')} ${what}`)
    return { name, what, own: mine.has(name), score: [...own].filter(w => asked.has(w)).length }
  }).filter(s => s.score > 0).sort((x, y) => y.score - x.score || Number(y.own) - Number(x.own)).slice(0, 6)
  if (!scored.length) return ''
  return `Skills that may help (to read one, put "skill:<name>" in "read"):\n${scored.map(s => `- ${s.name}${s.own && s.what ? `: ${s.what.slice(0, 100)}` : ''}`).join('\n')}`
}

/** The text of a skill, for an agent that asks for it. Only a name of the catalogue opens something. */
export function text(name) {
  if (!NAME.test(String(name))) return null
  const dir = sources().get(name)
  if (!dir) return null
  const body = readFileSync(join(dir, 'SKILL.md'), 'utf8')
  return body.length > MAX_TEXT ? `${body.slice(0, MAX_TEXT)}\n(…cut)` : body
}

/** Copies a folder with SKILL.md into the user's skills; adding it again updates it. */
export function add(folder) {
  const source = resolve(folder)
  const name = basename(source)
  if (!existsSync(join(source, 'SKILL.md'))) throw new Error(`no SKILL.md file in ${source}`)
  if (!NAME.test(name)) throw new Error(`invalid skill folder name "${name}" (lowercase, digits, dashes)`)
  const target = join(customDir(), name)
  if (source === target || source.startsWith(target + sep)) throw new Error('this skill is already in MYRMIND')
  mkdirSync(customDir(), { recursive: true, mode: 0o700 })
  rmSync(target, { recursive: true, force: true })
  cpSync(source, target, { recursive: true, dereference: true })
  return name
}

export function remove(name) {
  if (!NAME.test(String(name))) throw new Error(`invalid skill name: ${name}`)
  rmSync(join(customDir(), name), { recursive: true, force: true })
}

const linkTarget = file => { try { return lstatSync(file).isSymbolicLink() ? resolve(dirname(file), readlinkSync(file)) : null } catch { return null } }
const ours = target => [customDir(), vendorDir()].some(root => target.startsWith(root + sep))

/** Links the skills into a folder the clients read. Only links that point to our folders are ever replaced or removed:
 *  anything else in there is the user's. */
export function linkInto(dir) {
  mkdirSync(dir, { recursive: true })
  const wanted = sources()
  for (const name of readdirSync(dir)) {
    const target = linkTarget(join(dir, name))
    if (target && ours(target) && target !== wanted.get(name)) unlinkSync(join(dir, name))
  }
  let added = 0
  let kept = 0
  for (const [name, source] of wanted) {
    const file = join(dir, name)
    let exists = true
    try { lstatSync(file) } catch { exists = false }
    if (exists) { if (linkTarget(file) !== source) kept++; continue }
    symlinkSync(source, file, process.platform === 'win32' ? 'junction' : 'dir')
    added++
  }
  return { added, kept }
}
export const isDirectory = p => { try { return statSync(p).isDirectory() } catch { return false } }
