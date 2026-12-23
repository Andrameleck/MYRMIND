// Delivery records (scripts/delivery/): hashes, immutability, links and refusals, on archives built in the test. No real VSIX, no network, nothing written outside a temporary directory.
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { deflateRawSync, crc32 } from 'node:zlib'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { buildRecord, eventRecord, writeRecord, validateRecord, validateSet, contentSha256, archiveSha256, recordId, BUILD_JSON, readRecords } from '../delivery/records.mjs'
import { readZip } from '../delivery/zip.mjs'

const sha = b => createHash('sha256').update(b).digest('hex')
/** A ZIP writer for tests: entries [name, content, method 0|8]. */
function zip(entries) {
  const parts = [], central = []; let offset = 0
  for (const [name, content, method = 8] of entries) {
    const data = Buffer.from(content), n = Buffer.from(name), body = method === 8 ? deflateRawSync(data) : data, c = crc32(data)
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x800, 6); h.writeUInt16LE(method, 8); h.writeUInt32LE(c, 14); h.writeUInt32LE(body.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(n.length, 26)
    const d = Buffer.alloc(46); d.writeUInt32LE(0x02014b50, 0); d.writeUInt16LE(20, 4); d.writeUInt16LE(20, 6); d.writeUInt16LE(0x800, 8); d.writeUInt16LE(method, 10); d.writeUInt32LE(c, 16); d.writeUInt32LE(body.length, 20); d.writeUInt32LE(data.length, 24); d.writeUInt16LE(n.length, 28); d.writeUInt32LE(offset, 42)
    parts.push(h, n, body); central.push(d, n); offset += 30 + n.length + body.length
  }
  const cd = Buffer.concat(central), e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(entries.length, 8); e.writeUInt16LE(entries.length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(offset, 16)
  return Buffer.concat([...parts, cd, e])
}
const COMMIT = 'a'.repeat(40)
const buildJson = (o = {}) => JSON.stringify({ version: '1.2.3', commit: COMMIT, dirty: false, ...o })
const files = (bj = buildJson()) => [['[Content_Types].xml', '<x/>'], ['extension/package.json', '{"a":1}'], ['extension/engine/', '', 0], [BUILD_JSON, bj], ['extension/readme.md', 'héllo']]
const NOW = '2026-12-23T10:00:00Z'

test('the zip reader returns decompressed files, in stored and deflated entries', () => {
  const e = readZip(zip([['a.txt', 'abc', 0], ['b/c.txt', 'x'.repeat(500), 8]]))
  assert.deepEqual(e.map(x => [x.name, x.data.length]), [['a.txt', 3], ['b/c.txt', 500]])
})

test('the archive hash is the SHA-256 of the file and the content hash does not depend on the order of entries nor on compression', () => {
  const a = zip(files()), b = zip([...files()].reverse().map(([n, c]) => [n, c, 0]))
  assert.equal(archiveSha256(a), sha(a)); assert.notEqual(archiveSha256(a), archiveSha256(b))
  assert.equal(contentSha256(readZip(a)).sha256, contentSha256(readZip(b)).sha256)
  assert.equal(contentSha256(readZip(a)).files, 4, 'directories are ignored')
})

test('the content hash follows the method: lines of "sha256␠␠path", sorted by bytes of the NFC path', () => {
  const entries = [['b.txt', 'B'], ['a.txt', 'A'], ['é.txt', 'E']]
  const expected = sha(Buffer.from(['a.txt', 'b.txt', 'é.txt'].map(p => `${sha({ 'a.txt': 'A', 'b.txt': 'B', 'é.txt': 'E' }[p])}  ${p}\n`).join(''), 'utf8'))
  assert.equal(contentSha256(readZip(zip(entries))).sha256, expected)
  assert.equal(contentSha256(readZip(zip([['e\u0301.txt', 'E']]))).sha256, contentSha256(readZip(zip([['é.txt', 'E']]))).sha256, 'NFC normalisation')
})

test('a duplicated or invalid path fails; the variant without build.json differs from the full hash and is named', () => {
  assert.throws(() => contentSha256(readZip(zip([['a', '1'], ['a', '2']]))), /duplicate/)
  for (const bad of ['../x', '/x', 'a//b', './a', 'a\\b']) assert.throws(() => contentSha256(readZip(zip([[bad, '1']]))), /invalid path/, bad)
  const r = buildRecord({ archive: zip(files()), now: NOW })
  assert.notEqual(r.content.sha256, r.contentWithoutBuildJson.sha256)
  assert.equal(r.contentWithoutBuildJson.algorithm, 'content-v1-without-build-json'); assert.deepEqual(r.contentWithoutBuildJson.excluded, [BUILD_JSON])
  assert.equal(r.buildJson.sha256, sha(buildJson()), 'the hash of build.json is kept apart')
})

test('two builds of one version with another build.json share the variant hash and differ in everything else', () => {
  const a = buildRecord({ archive: zip(files(buildJson({ commit: 'b'.repeat(40) }))), now: NOW }), b = buildRecord({ archive: zip(files()), now: NOW })
  assert.equal(a.version, b.version); assert.notEqual(a.artifact.archiveSha256, b.artifact.archiveSha256); assert.notEqual(a.content.sha256, b.content.sha256)
  assert.equal(a.contentWithoutBuildJson.sha256, b.contentWithoutBuildJson.sha256)
  assert.deepEqual(validateSet([a, b]), [], 'several builds of one version are allowed')
})

test('a build record is deterministic and sound; an archive without build.json is refused', () => {
  const arc = zip(files()); const r = buildRecord({ archive: arc, file: '/x/curia-1.2.3.vsix', now: NOW })
  assert.deepEqual(r, buildRecord({ archive: arc, file: '/x/curia-1.2.3.vsix', now: NOW })); assert.equal(r.archive.file, 'curia-1.2.3.vsix', 'no private path is kept')
  assert.deepEqual(validateRecord(r), [])
  assert.throws(() => buildRecord({ archive: zip([['a', '1']]), now: NOW }), /build\.json/)
})

test('a record cannot be modified without being noticed', () => {
  const r = buildRecord({ archive: zip(files()), now: NOW })
  assert.match(validateRecord({ ...r, version: '9.9.9' }).join(), /id: does not match/)
  assert.match(validateRecord({ ...r, commit: 'z'.repeat(40) }).join(), /commit/)
  assert.equal(recordId({ ...r, id: undefined, version: '9.9.9' }) === r.id, false)
})

test('a dirty build is not publishable; a publication needs an authorisation and a build of the same archive', () => {
  const dirty = buildRecord({ archive: zip(files(buildJson({ dirty: true }))), now: NOW }), clean = buildRecord({ archive: zip(files()), now: NOW })
  const pub = b => eventRecord({ kind: 'publish', archiveSha256: b.artifact.archiveSha256, now: NOW, details: { channel: 'marketplace', authorisation: 'issue comment 1' } })
  assert.match(validateSet([dirty, pub(dirty)]).join(), /dirty/); assert.deepEqual(validateSet([clean, pub(clean)]), [])
  assert.match(validateSet([pub(clean)]).join(), /no build record/)
  assert.match(validateRecord(eventRecord({ kind: 'publish', archiveSha256: clean.artifact.archiveSha256, now: NOW, details: { channel: 'm' } })).join(), /authorisation/)
})

test('later events are new records linked by hash: the build record is not touched', () => {
  const dir = mkdtempSync(join(tmpdir(), 'deliv-')); const b = buildRecord({ archive: zip(files()), now: NOW }); const p = writeRecord(dir, b); const before = readFileSync(p, 'utf8')
  const inst = eventRecord({ kind: 'install', archiveSha256: b.artifact.archiveSha256, now: NOW, details: { installedVersion: '1.2.3', client: 'code 1.0', userData: { unchanged: true } } })
  const ver = eventRecord({ kind: 'verify', archiveSha256: b.artifact.archiveSha256, now: '2026-12-24T10:00:00Z', details: { matches: true, method: 'archive retrieved, SHA-256 compared' } })
  writeRecord(dir, inst); writeRecord(dir, ver)
  assert.equal(readFileSync(p, 'utf8'), before); assert.throws(() => writeRecord(dir, b), /EEXIST/, 'a record is never overwritten')
  assert.deepEqual(validateSet(readRecords(dir).map(r => r.record)), []); assert.equal(readRecords(dir).length, 3)
  assert.match(validateSet([b, { ...inst, installedVersion: '1.2.4' }]).join(), /id: does not match|differs/)
})

test('the command line: hash and check work, and check fails on an altered record', () => {
  const dir = mkdtempSync(join(tmpdir(), 'deliv-cli-')); const arc = join(dir, 'a.vsix'); writeFileSync(arc, zip(files()))
  const run = (...a) => spawnSync('node', [new URL('../delivery/record.mjs', import.meta.url).pathname, ...a], { encoding: 'utf8' })
  const h = JSON.parse(run('hash', arc).stdout); assert.equal(h.archiveSha256, sha(readFileSync(arc)))
  const out = join(dir, 'records'); assert.equal(run('build', arc, '--dir', out).status, 0); assert.equal(run('check', out).status, 0)
  const f = join(out, readRecords(out)[0].file); writeFileSync(f, readFileSync(f, 'utf8').replace('1.2.3', '1.2.4')); assert.equal(run('check', out).status, 1)
})
