// Agent skills: the bundled ones (vendor/mattpocock-skills) and the user's own, one folder each in ~/.config/curia/skills.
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

/** What every agent is told, kept short because it is paid for in every call: the user's own skills with what each is for, the
 *  included ones by name only. The text of any of them is one "read" away. */
export function catalogue() {
  const mine = new Set(list().map(s => s.name))
  const rows = [...sources()].filter(([name]) => mine.has(name)).slice(0, MAX_LISTED).map(([name, dir]) => { try { return `- ${name}: ${describe(dir).slice(0, 100) || '(no description)'}` } catch { return `- ${name}` } })
  const included = [...sources().keys()].filter(n => !mine.has(n)).slice(0, MAX_LISTED)
  if (!rows.length && !included.length) return ''
  return `Skills (to read one, put "skill:<name>" in "read"):${rows.length ? `\n${rows.join('\n')}` : ''}${included.length ? `\nIncluded: ${included.join(', ')}` : ''}`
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
