// The knowledge of a project as Markdown: readable, versionable if the user wishes, and re-importable. A file carries its
// provenance (author, mission, conditions, evidence, links, status when it was written). Importing never trusts the status
// it finds: what comes in is a candidate, with its origin recorded, until proofs of this installation say otherwise.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { toClaim, originOfClaim, hasOrigin } from '../core/knowledge.mjs'
import { canonical } from '../core/util.mjs'
import { secretsIn } from './store.mjs'

export const WIKI_FORMAT = 'myrmind-knowledge/1'
const SHARED = ['project', 'global']
const hashOf = claim => createHash('sha256').update(canonical({ kind: claim.kind, text: claim.text, conditions: claim.conditions })).digest('hex')
const safe = name => String(name).replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 120)

/**
 * Writes the claims of the project to <dir>/knowledge. By default the consolidated ones (project or global scope, not
 * rejected or replaced); `all` adds the rest. A claim that holds something that looks like a secret is not written.
 * @param {any} db @param {string} dir @param {{all?: boolean}} [options]
 */
export function exportKnowledge(db, dir, { all = false } = {}) {
  const out = join(dir, 'knowledge')
  mkdirSync(out, { recursive: true })
  const claims = db.prepare('SELECT * FROM claims ORDER BY id').all().map(toClaim)
    .filter(c => all || (SHARED.includes(c.scope) && !['rejected', 'superseded', 'stale'].includes(c.status) && !c.batch))
  for (const name of readdirSync(out)) if (name.endsWith('.md') && name !== 'index.md') rmSync(join(out, name))
  const written = []
  const skipped = []
  for (const c of claims) {
    const evidence = db.prepare('SELECT type, ref, author, strength, judged FROM evidence WHERE claim = ? AND revision = ? ORDER BY id').all(c.id, c.revision).map(e => ({ ...e }))
    const links = db.prepare('SELECT type, target FROM links WHERE source = ? ORDER BY type, target').all(c.id).map(l => ({ ...l }))
    const front = { format: WIKI_FORMAT, id: c.id, revision: c.revision, kind: c.kind, scope: c.scope, status: c.status, author: c.author, mission: c.mission, conditions: c.conditions, files: c.files, evidence, links, sha256: hashOf(c), ...c.kind === 'failure' ? { origin: originOfClaim(c).text, originStructured: hasOrigin(c) } : {} }
    if (secretsIn(front).length || secretsIn(c.text).length) { skipped.push(c.id); continue }
    const file = `${safe(c.id)}.md`
    writeFileSync(join(out, file), `---\n${JSON.stringify(front)}\n---\n${c.text}\n`)
    written.push({ id: c.id, file, status: c.status, kind: c.kind, text: c.text, origin: c.kind === 'failure' ? (hasOrigin(c) ? originOfClaim(c).text : `[Interpretation: ${originOfClaim(c).text}]`) : null, structured: c.kind === 'failure' && hasOrigin(c) })
  }
  const index = ['# Knowledge of this project', '', 'Written by MYRMIND. The status is the one the claim had when it was written; an import does not trust it.', '',
    ...written.map(w => `- [${w.id}](${w.file}) — ${w.status}, ${w.kind}: ${(w.structured ? w.text.split('\n')[0].replace(/\s*Origin: [^.]*\.$/, '') : w.text.split('\n')[0]).slice(0, 120)}${w.origin ? ` ${w.origin}` : ''}`), '']
  writeFileSync(join(out, 'index.md'), index.join('\n'))
  return { written: written.length, skipped, dir: out }
}

/** Reads a file of the export: its metadata and its text, or why it is not one. */
export function parseEntry(source) {
  const m = /^---\n(.*)\n---\n([\s\S]*?)\n?$/.exec(source)
  if (!m) return { error: 'not a MYRMIND knowledge file' }
  let front
  try { front = JSON.parse(m[1]) } catch { return { error: 'unreadable metadata' } }
  if (front?.format !== WIKI_FORMAT) return { error: `unknown format: ${front?.format}` }
  const text = m[2].trim()
  if (!text) return { error: 'empty text' }
  if (typeof front.kind !== 'string' || typeof front.id !== 'string') return { error: 'incomplete metadata' }
  if (hashOf({ kind: front.kind, text, conditions: front.conditions ?? {} }) !== front.sha256) return { error: 'the text or the conditions were changed after the export' }
  return { front, text }
}

/**
 * Brings the files of a knowledge folder in, as candidates of the project, written in the user's name, with their origin as
 * reports (which support nothing). A claim already known is left as it is.
 * @param {{execute(c: any): {ok: boolean, why?: string}, view(m: string): any}} engine @param {string} from
 */
export function importKnowledge(engine, from) {
  if (!existsSync(from)) throw new Error(`import: no such folder: ${from}`)
  const mission = `import-${Date.now().toString(36)}`
  const run = (type, author, payload, key) => engine.execute({ key: key ?? `${mission}:${type}:${Math.random()}`, type, mission, author, payload })
  const files = readdirSync(from).filter(f => f.endsWith('.md') && f !== 'index.md').sort()
  const result = { imported: 0, known: 0, refused: /** @type {{file: string, why: string}[]} */ ([]), mission }
  const entries = files.map(file => ({ file, ...parseEntry(readFileSync(join(from, file), 'utf8')) }))
  if (!entries.some(e => !e.error)) { for (const e of entries) result.refused.push({ file: e.file, why: String(e.error) }); return result }
  const made = run('mission.create', 'user', { mode: 'agent', objective: 'Import of knowledge', criteria: [{ id: 'import' }], budget: { tokens: 1, maxActivations: 1, maxConcurrent: 1 }, params: {} })
  if (!made.ok) throw new Error(`import: ${made.why}`)
  const ids = new Map()
  for (const e of entries) {
    if (e.error) { result.refused.push({ file: e.file, why: e.error }); continue }
    const { front, text } = /** @type {any} */ (e)
    const name = `imp-${String(front.sha256).slice(0, 12)}`
    ids.set(front.id, name)
    const done = run('claim.assert', 'user', { claim: name, kind: front.kind, scope: 'project', text, conditions: front.conditions ?? {}, files: front.files ?? [] })
    if (!done.ok) { if (/already (known|exists)/.test(String(done.why))) result.known++; else result.refused.push({ file: e.file, why: String(done.why) }); continue }
    result.imported++
    // Where it came from, kept as reports: they support nothing, the claim stays a candidate.
    run('evidence.attach', 'user', { claim: name, type: 'report', ref: `imported from ${front.id} r${front.revision} (author ${front.author}, mission ${front.mission}, was ${front.status})`.slice(0, 400), revision: 1 })
    for (const ev of front.evidence ?? []) run('evidence.attach', 'user', { claim: name, type: 'report', ref: `original ${ev.type}: ${ev.ref}${ev.judged ? ` (${ev.judged})` : ''}`.slice(0, 400), revision: 1 })
  }
  for (const e of entries) if (!e.error) for (const l of /** @type {any} */ (e).front.links ?? []) {
    const a = ids.get(/** @type {any} */ (e).front.id)
    const b = ids.get(l.target)
    if (a && b && a !== b) run('claim.link', 'user', { from: a, to: b, type: l.type })
  }
  run('mission.close', 'engine', { status: 'SUCCESS' })
  return result
}
