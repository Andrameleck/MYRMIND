// Delivery records: one immutable JSON file per event (build, install, publish, verify), linked to the artifact by the SHA-256 of its archive. Nothing here writes into the repository, commits,
// pushes or publishes: `buildRecord` returns an object, `writeRecord` writes a new file somewhere the caller chose and refuses to overwrite. Procedure: docs/technical/delivery-records.md.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { readZip } from './zip.mjs'

export const SCHEMA = 'myrmind-delivery-record/1'
export const KINDS = ['build', 'install', 'publish', 'verify']
export const CONTENT_ALGORITHM = 'content-v1'
export const CONTENT_ALGORITHM_NO_BUILD = 'content-v1-without-build-json'
export const BUILD_JSON = 'extension/engine/build.json'

const sha = b => createHash('sha256').update(b).digest('hex')
const SHA = /^[0-9a-f]{64}$/, COMMIT = /^[0-9a-f]{40}$/, VERSION = /^\d+\.\d+\.\d+$/, ISO = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/

/** SHA-256 of the whole archive file: the identity of one artifact. @param {Buffer} archive */
export const archiveSha256 = archive => sha(archive)

/** A path as the method writes it: NFC, `/` separators, no `./` prefix; an absolute path, `..`, an empty name or a backslash is refused. */
export function normalPath(name) {
  const p = name.normalize('NFC')
  if (!p || p.startsWith('/') || p.includes('\\') || p.split('/').some(s => s === '..' || s === '') || p.startsWith('./')) throw new Error(`content: invalid path in the archive: ${JSON.stringify(name)}`)
  return p
}

/**
 * The canonical fingerprint of what an archive distributes, `content-v1`: for each FILE (directories ignored) the line `<sha256 of the decompressed content>␠␠<path>\n`, the paths normalised (NFC, `/`)
 * and sorted by their UTF-8 bytes; the fingerprint is the SHA-256 of those lines as UTF-8. A duplicated or invalid path fails. `without` lists paths left out: the variant is then named
 * `content-v1-without-build-json` by the caller and is never to be called "the content hash".
 * @param {{name: string, data: Buffer, directory: boolean}[]} entries @param {string[]} [without]
 */
export function contentSha256(entries, without = []) {
  const seen = new Set(), lines = []
  for (const e of entries) {
    if (e.directory) continue
    const p = normalPath(e.name)
    if (seen.has(p)) throw new Error(`content: duplicate path in the archive: ${p}`)
    seen.add(p)
    if (!without.includes(p)) lines.push([Buffer.from(p, 'utf8'), `${sha(e.data)}  ${p}\n`])
  }
  lines.sort((a, b) => Buffer.compare(a[0], b[0]))
  return { sha256: sha(Buffer.from(lines.map(l => l[1]).join(''), 'utf8')), files: lines.length }
}

/** Canonical JSON: keys sorted, no whitespace. */
export const canonical = v => Array.isArray(v) ? `[${v.map(canonical).join(',')}]` : v && typeof v === 'object' ? `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}` : JSON.stringify(v)
/** The identifier of a record: the first 16 hex digits of the SHA-256 of its canonical body (every field but `id`). A change of the body changes the identifier. */
export const recordId = body => sha(canonical(body)).slice(0, 16)
const seal = body => ({ ...body, id: recordId(body) })
export const fileNameOf = record => `${record.kind}-${record.id}.json`

/**
 * The build record of a VSIX, from its bytes. `now` is an ISO date given by the caller (it is not read from a clock here, so that the function is deterministic). The `buildJson` of the archive is
 * parsed and kept as it is, with its own hash, apart from the fingerprints. `declared` is free text the caller states (tests run, typecheck): it is NOT verified by this function.
 * @param {{archive: Buffer, file?: string, now: string, declared?: any}} o
 */
export function buildRecord({ archive, file, now, declared }) {
  const entries = readZip(archive)
  const bj = entries.find(e => e.name === BUILD_JSON)
  if (!bj) throw new Error(`build: ${BUILD_JSON} is not in the archive: the commit of the build is unknown`)
  const build = JSON.parse(bj.data.toString('utf8'))
  const content = contentSha256(entries), without = contentSha256(entries, [BUILD_JSON])
  const body = { schema: SCHEMA, kind: 'build', createdAt: now, artifact: { archiveSha256: archiveSha256(archive) },
    version: build.version, commit: build.commit, dirty: build.dirty,
    archive: { file: file ? basename(file) : null, bytes: archive.length, entries: entries.filter(e => !e.directory).length },
    content: { algorithm: CONTENT_ALGORITHM, sha256: content.sha256, files: content.files },
    contentWithoutBuildJson: { algorithm: CONTENT_ALGORITHM_NO_BUILD, sha256: without.sha256, files: without.files, excluded: [BUILD_JSON] },
    buildJson: { sha256: sha(bj.data), value: build }, declared: declared ?? null }
  return seal(body)
}

/** An event after the build, linked to the artifact by the hash of its archive. @param {{kind: 'install'|'publish'|'verify', archiveSha256: string, now: string, details: any}} o */
export function eventRecord({ kind, archiveSha256: a, now, details }) {
  if (!['install', 'publish', 'verify'].includes(kind)) throw new Error(`record: not an event kind: ${kind}`)
  return seal({ schema: SCHEMA, kind, createdAt: now, artifact: { archiveSha256: a }, ...details })
}

/** A new file, never an existing one: a record is not rewritten. @returns {string} the path */
export function writeRecord(dir, record) {
  mkdirSync(dir, { recursive: true })
  const path = join(dir, fileNameOf(record))
  writeFileSync(path, JSON.stringify(record, null, 2) + '\n', { flag: 'wx' })
  return path
}

/** Problems of one record taken alone (empty when sound). @returns {string[]} */
export function validateRecord(r) {
  const bad = []
  const need = (ok, why) => { if (!ok) bad.push(why) }
  need(r && typeof r === 'object' && !Array.isArray(r), 'record: not an object')
  if (bad.length) return bad
  need(r.schema === SCHEMA, `schema: expected ${SCHEMA}`)
  need(KINDS.includes(r.kind), `kind: one of ${KINDS.join(', ')}`)
  need(typeof r.createdAt === 'string' && ISO.test(r.createdAt), 'createdAt: an ISO 8601 UTC date')
  need(SHA.test(r.artifact?.archiveSha256 ?? ''), 'artifact.archiveSha256: 64 hex digits')
  const { id, ...body } = r
  need(id === recordId(body), 'id: does not match the content of the record (a record is never modified)')
  if (r.kind === 'build') {
    need(VERSION.test(r.version ?? ''), 'version: X.Y.n')
    need(COMMIT.test(r.commit ?? ''), 'commit: 40 hex digits')
    need(typeof r.dirty === 'boolean', 'dirty: a boolean')
    need(r.content?.algorithm === CONTENT_ALGORITHM && SHA.test(r.content?.sha256 ?? ''), `content: ${CONTENT_ALGORITHM} and a SHA-256`)
    need(r.contentWithoutBuildJson?.algorithm === CONTENT_ALGORITHM_NO_BUILD && SHA.test(r.contentWithoutBuildJson?.sha256 ?? ''), `contentWithoutBuildJson: ${CONTENT_ALGORITHM_NO_BUILD} and a SHA-256`)
    need(SHA.test(r.buildJson?.sha256 ?? ''), 'buildJson.sha256: 64 hex digits')
    need(r.buildJson?.value?.version === r.version && r.buildJson?.value?.commit === r.commit && r.buildJson?.value?.dirty === r.dirty, 'buildJson: version, commit and dirty differ from the record')
    need(Number.isInteger(r.archive?.bytes) && r.archive.bytes > 0, 'archive.bytes: a positive integer')
  } else if (r.kind === 'install') {
    need(VERSION.test(r.installedVersion ?? ''), 'installedVersion: X.Y.n')
    need(typeof r.client === 'string' && r.client.length > 0, 'client: what was installed into (name and version)')
    need(typeof r.userData?.unchanged === 'boolean', 'userData.unchanged: a boolean, from the fingerprint before and after')
  } else if (r.kind === 'publish') {
    need(typeof r.channel === 'string' && r.channel.length > 0, 'channel: where it was published')
    need(typeof r.authorisation === 'string' && r.authorisation.length > 0, 'authorisation: a reference to the explicit authorisation (a publication without one is not recorded)')
  } else if (r.kind === 'verify') {
    need(typeof r.matches === 'boolean', 'matches: a boolean')
    need(typeof r.method === 'string' && r.method.length > 0, 'method: how the artifact was retrieved and compared')
  }
  return bad
}

/**
 * Problems of a set of records together: each record, unique identifiers, every event linked to a build of the same archive, a publication only of a build that is not `dirty`. Several builds of
 * one version are allowed. @param {any[]} records @returns {string[]}
 */
export function validateSet(records) {
  const bad = []
  const ids = new Set(), builds = new Map()
  for (const [i, r] of records.entries()) {
    for (const why of validateRecord(r)) bad.push(`#${i + 1} ${r?.kind ?? '?'} ${r?.id ?? '?'}: ${why}`)
    if (r?.id) { if (ids.has(`${r.kind}-${r.id}`)) bad.push(`#${i + 1}: duplicate record ${r.kind}-${r.id}`); ids.add(`${r.kind}-${r.id}`) }
    if (r?.kind === 'build') builds.set(r.artifact?.archiveSha256, r)
  }
  for (const [i, r] of records.entries()) {
    if (!r || r.kind === 'build') continue
    const b = builds.get(r.artifact?.archiveSha256)
    if (!b) { bad.push(`#${i + 1} ${r.kind} ${r.id}: no build record for archive ${String(r.artifact?.archiveSha256).slice(0, 12)}…`); continue }
    if (r.kind === 'publish' && b.dirty) bad.push(`#${i + 1} publish ${r.id}: the build is dirty: it is not publishable`)
    if (r.kind === 'install' && r.installedVersion !== b.version) bad.push(`#${i + 1} install ${r.id}: installed version ${r.installedVersion} differs from the build ${b.version}`)
  }
  return bad
}

export function readRecords(dir) {
  return readdirSync(dir).filter(f => f.endsWith('.json')).sort().map(f => ({ file: f, record: JSON.parse(readFileSync(join(dir, f), 'utf8')) }))
}
export { existsSync }
