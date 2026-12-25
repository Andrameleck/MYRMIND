// Delivery records: one immutable JSON file per event (build, install, publish, verify), linked to the artifact by the SHA-256 of its archive. Nothing here writes into the repository, commits,
// pushes or publishes: `buildRecord` returns an object, `writeRecord` writes a new file somewhere the caller chose and refuses to overwrite. Procedure: docs/technical/delivery-records.md.
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { readZip } from './zip.mjs'

export const SCHEMA = 'myrmind-delivery-record/1'
export const KINDS = ['build', 'attempt', 'install', 'publish', 'verify']
export const CONTENT_ALGORITHM = 'content-v1'
export const CONTENT_ALGORITHM_NO_BUILD = 'content-v1-without-build-json'
export const BUILD_JSON = 'extension/engine/build.json'

/** Fields owned by the record itself, never by the caller's details. */
export const RESERVED = ['schema', 'kind', 'createdAt', 'artifact', 'id']
const sha = b => createHash('sha256').update(b).digest('hex')
const SHA = /^[0-9a-f]{64}$/, COMMIT = /^[0-9a-f]{40}$/, VERSION = /^\d+\.\d+\.\d+$/, ISO = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/

/** SHA-256 of the whole archive file: the identity of one artifact. @param {Buffer} archive */
export const archiveSha256 = archive => sha(archive)

/** A path as the method writes it: NFC, `/` separators; an absolute path, an empty, `.` or `..` component, a backslash or a control character (the line separator of the method is a newline) is refused. */
export function normalPath(name) {
  const p = name.normalize('NFC')
  if (!p || /[\u0000-\u001f\u007f]/.test(p) || p.startsWith('/') || p.includes('\\') || p.split('/').some(s => s === '..' || s === '' || s === '.')) throw new Error(`content: invalid path in the archive: ${JSON.stringify(name)}`)
  return p
}

/**
 * The canonical fingerprint of what an archive distributes, `content-v1`: for each FILE (directories ignored) the line `<sha256 of the decompressed content>␠␠<path>\n`, the paths normalised (NFC, `/`)
 * and sorted by their UTF-8 bytes; the fingerprint is the SHA-256 of those lines as UTF-8. A duplicated or invalid path fails. The fingerprint covers the **paths and the decompressed contents only**: not the order of entries, the compression, the dates, the permissions nor other ZIP metadata (the identity of the archive file is its own SHA-256, `archiveSha256`). `without` lists paths left out: the variant is then named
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

/** An event after the build, linked to the artifact by the hash of its archive. `attempt`: a delivery attempt BEGUN (run key, origin) before the installation: it is what lets a started-but-unfinished attempt be told from an old success. @param {{kind: 'attempt'|'install'|'publish'|'verify', archiveSha256: string, now: string, details: any}} o */
export function eventRecord({ kind, archiveSha256: a, now, details = {} }) {
  if (!['attempt', 'install', 'publish', 'verify'].includes(kind)) throw new Error(`record: not an event kind: ${kind}`)
  if (!details || typeof details !== 'object' || Array.isArray(details)) throw new Error('record: details must be an object')
  for (const k of RESERVED) if (Object.hasOwn(details, k)) throw new Error(`record: details may not set the structural field ${k}`)
  // structural fields last: nothing in details can take their place
  return seal({ ...details, schema: SCHEMA, kind, createdAt: now, artifact: { archiveSha256: a } })
}

/** A new file, never an existing one: a record is not rewritten. `priv`: folders created here are 0700 and the file 0600 (where the system honours it); an existing folder is never changed. @returns {string} the path */
export function writeRecord(dir, record, { priv = false } = {}) {
  mkdirSync(dir, priv ? { recursive: true, mode: 0o700 } : { recursive: true })
  const path = join(dir, fileNameOf(record))
  writeFileSync(path, JSON.stringify(record, null, 2) + '\n', priv ? { flag: 'wx', mode: 0o600 } : { flag: 'wx' })
  return path
}

/** A real UTC date: the text must be what the calendar date prints back (30 February or 25:00 are refused). */
export function isRealDate(text) {
  if (typeof text !== 'string' || !ISO.test(text)) return false
  const d = new Date(text)
  if (Number.isNaN(d.getTime())) return false
  return d.toISOString().slice(0, 19) === text.slice(0, 19)
}

const FIELDS = {
  build: ['version', 'commit', 'dirty', 'archive', 'content', 'contentWithoutBuildJson', 'buildJson', 'declared'],
  attempt: ['run', 'origin'],
  install: ['installedVersion', 'client', 'userData', 'notes'],
  publish: ['channel', 'authorisation', 'publishedVersion', 'notes'],
  verify: ['matches', 'method', 'notes']
}
const BASE = ['schema', 'kind', 'createdAt', 'artifact', 'id']

/**
 * STRUCTURAL validation of one record taken alone (empty when sound): shape, required fields, real dates, internal coherence, no unknown field. It does NOT show that the event
 * took place, that the archive exists, that the commit is real, nor that an authorisation exists: `authorisation` is a free text reference that nothing here checks. Those are other
 * verifications (verifyArtifact, a git check, a look at the installed or published artifact), see docs/technical/delivery-records.md.
 * @returns {string[]}
 */
export function validateRecord(r) {
  const bad = []
  const need = (ok, why) => { if (!ok) bad.push(why) }
  need(r && typeof r === 'object' && !Array.isArray(r), 'record: not an object')
  if (bad.length) return bad
  need(r.schema === SCHEMA, `schema: expected ${SCHEMA}`)
  need(KINDS.includes(r.kind), `kind: one of ${KINDS.join(', ')}`)
  need(isRealDate(r.createdAt), 'createdAt: a real ISO 8601 UTC date')
  need(SHA.test(r.artifact?.archiveSha256 ?? ''), 'artifact.archiveSha256: 64 hex digits')
  need(r.artifact && typeof r.artifact === 'object' && Object.keys(r.artifact).join() === 'archiveSha256', 'artifact: only archiveSha256')
  need(typeof r.id === 'string' && /^[0-9a-f]{16}$/.test(r.id), 'id: 16 hex digits')
  const { id, ...body } = r
  need(id === recordId(body), 'id: does not match the content of the record (a record is never modified)')
  if (KINDS.includes(r.kind)) for (const k of Object.keys(r)) need([...BASE, ...FIELDS[r.kind]].includes(k), `${k}: not a field of a ${r.kind} record`)
  if (r.kind === 'build') {
    need(VERSION.test(r.version ?? ''), 'version: X.Y.n')
    need(COMMIT.test(r.commit ?? ''), 'commit: 40 hex digits')
    need(typeof r.dirty === 'boolean', 'dirty: a boolean')
    need(r.content?.algorithm === CONTENT_ALGORITHM && SHA.test(r.content?.sha256 ?? ''), `content: ${CONTENT_ALGORITHM} and a SHA-256`)
    need(r.contentWithoutBuildJson?.algorithm === CONTENT_ALGORITHM_NO_BUILD && SHA.test(r.contentWithoutBuildJson?.sha256 ?? ''), `contentWithoutBuildJson: ${CONTENT_ALGORITHM_NO_BUILD} and a SHA-256`)
    need(JSON.stringify(r.contentWithoutBuildJson?.excluded) === JSON.stringify([BUILD_JSON]), `contentWithoutBuildJson.excluded: exactly [${BUILD_JSON}]`)
    need(Number.isInteger(r.content?.files) && r.content.files >= 1, 'content.files: a positive integer')
    need(r.contentWithoutBuildJson?.files === r.content?.files - 1, 'contentWithoutBuildJson.files: one less than content.files (build.json)')
    need(r.archive?.entries === r.content?.files, 'archive.entries: must equal content.files (files, directories excluded)')
    need(r.content?.sha256 !== r.contentWithoutBuildJson?.sha256, 'content and contentWithoutBuildJson: the two fingerprints can not be equal')
    need(SHA.test(r.buildJson?.sha256 ?? ''), 'buildJson.sha256: 64 hex digits')
    need(r.buildJson?.value?.version === r.version && r.buildJson?.value?.commit === r.commit && r.buildJson?.value?.dirty === r.dirty, 'buildJson: version, commit and dirty differ from the record')
    need(Number.isInteger(r.archive?.bytes) && r.archive.bytes > 0, 'archive.bytes: a positive integer')
    need(r.archive?.file === null || (typeof r.archive?.file === 'string' && !/[\\/]/.test(r.archive.file)), 'archive.file: a bare file name (no directory)')
    need(r.declared === null || (typeof r.declared === 'object' && !Array.isArray(r.declared)), 'declared: null or an object (free statements, not verified)')
  } else if (r.kind === 'install') {
    need(VERSION.test(r.installedVersion ?? ''), 'installedVersion: X.Y.n')
    need(typeof r.client === 'string' && r.client.length > 0, 'client: what was installed into (name and version)')
    need(typeof r.userData?.unchanged === 'boolean' || (r.userData?.unchanged === null && r.userData?.source === 'declared'), 'userData.unchanged: a boolean, from the fingerprint before and after (null only as a declaration that the data was NOT verified)')
    need(r.userData?.source === undefined || ['automated-fingerprint', 'declared'].includes(r.userData.source), 'userData.source: automated-fingerprint (compared by the script) or declared (stated by a person)')
    need(r.notes === undefined || (r.notes && typeof r.notes === 'object' && !Array.isArray(r.notes)), 'notes: an object')
  } else if (r.kind === 'attempt') {
    need(typeof r.run === 'string' && /^[A-Za-z0-9._:-]{1,80}$/.test(r.run), 'run: the key of the delivery run (1 to 80 characters: letters, digits, . _ : -)')
    need(['deliver.sh', 'manual'].includes(r.origin), 'origin: deliver.sh or manual')
  } else if (r.kind === 'publish') {
    need(typeof r.channel === 'string' && r.channel.length > 0, 'channel: where it was published')
    need(typeof r.authorisation === 'string' && r.authorisation.length > 0, 'authorisation: a reference to the explicit authorisation (a text: its existence is NOT checked)')
    need(r.publishedVersion === undefined || VERSION.test(r.publishedVersion), 'publishedVersion: X.Y.n')
  } else if (r.kind === 'verify') {
    need(typeof r.matches === 'boolean', 'matches: a boolean')
    need(typeof r.method === 'string' && r.method.length > 0, 'method: how the artifact was retrieved and compared')
  }
  return bad
}

/**
 * Structural validation of a set of records together: each record, unique identifiers, every event linked to a build of the same archive, a publication only of a build that is not
 * `dirty`, versions that agree. Several builds of one version are allowed. `files` (optional, the file name of each record) checks that a name is `<kind>-<id>.json` of its content.
 * @param {any[]} records @param {string[]} [files] @returns {string[]}
 */
export function validateSet(records, files) {
  const bad = []
  const ids = new Set(), builds = new Map()
  for (const [i, r] of records.entries()) {
    for (const why of validateRecord(r)) bad.push(`#${i + 1} ${r?.kind ?? '?'} ${r?.id ?? '?'}: ${why}`)
    if (typeof r?.id === 'string') { if (ids.has(r.id)) bad.push(`#${i + 1}: duplicate identifier ${r.id}`); ids.add(r.id) }
    if (files && r && typeof r === 'object' && files[i] !== fileNameOf(r)) bad.push(`#${i + 1}: file name ${files[i]} does not match the record (${fileNameOf(r)})`)
    if (r?.kind === 'build') {
      const key = r.artifact?.archiveSha256
      if (builds.has(key)) bad.push(`#${i + 1}: a second build record for the same archive ${String(key).slice(0, 12)}…`)
      builds.set(key, r)
    }
  }
  for (const [i, r] of records.entries()) {
    if (!r || r.kind === 'build') continue
    const b = builds.get(r.artifact?.archiveSha256)
    if (!b) { bad.push(`#${i + 1} ${r.kind} ${r.id}: no build record for archive ${String(r.artifact?.archiveSha256).slice(0, 12)}…`); continue }
    if (r.createdAt < b.createdAt) bad.push(`#${i + 1} ${r.kind} ${r.id}: dated before its build`)
    if (r.kind === 'publish' && b.dirty) bad.push(`#${i + 1} publish ${r.id}: the build is dirty: it is not publishable`)
    if (r.kind === 'install' && r.installedVersion !== b.version) bad.push(`#${i + 1} install ${r.id}: installed version ${r.installedVersion} differs from the build ${b.version}`)
    if (r.kind === 'publish' && r.publishedVersion !== undefined && r.publishedVersion !== b.version) bad.push(`#${i + 1} publish ${r.id}: published version ${r.publishedVersion} differs from the build ${b.version}`)
  }
  return bad
}

/**
 * ARTIFACT verification: recomputes from the archive bytes what a build record states (archive hash, size, entries, both fingerprints, build.json and its hash) and lists the differences.
 * It shows the record describes THIS archive; nothing about where the archive came from, the commit's reality, an installation or a publication.
 * @param {any} record a build record @param {Buffer} archive @returns {string[]}
 */
export function verifyArtifact(record, archive) {
  const bad = []
  if (record?.kind !== 'build') return ['verifyArtifact: a build record is needed']
  let again
  try { again = buildRecord({ archive, now: record.createdAt, file: record.archive?.file ?? undefined, declared: record.declared ?? undefined }) } catch (e) { return [`the archive can not be read: ${e.message}`] }
  for (const k of ['artifact', 'version', 'commit', 'dirty', 'content', 'contentWithoutBuildJson', 'buildJson']) if (canonical(again[k]) !== canonical(record[k])) bad.push(`${k}: differs from what the archive gives`)
  if (again.archive.bytes !== record.archive?.bytes || again.archive.entries !== record.archive?.entries) bad.push('archive: size or entry count differs from what the archive gives')
  return bad
}

export function readRecords(dir) {
  return readdirSync(dir).filter(f => f.endsWith('.json')).sort().map(f => ({ file: f, record: JSON.parse(readFileSync(join(dir, f), 'utf8')) }))
}
