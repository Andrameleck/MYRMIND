// Delivery records (scripts/delivery/): hashes, immutability, links and refusals, on archives built in the test. No real VSIX, no network, nothing written outside a temporary directory.
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { deflateRawSync, crc32 } from 'node:zlib'
import { mkdtempSync, readFileSync, writeFileSync, copyFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { buildRecord, eventRecord, writeRecord, validateRecord, validateSet, verifyArtifact, isRealDate, RESERVED, contentSha256, archiveSha256, recordId, BUILD_JSON, readRecords, fileNameOf } from '../delivery/records.mjs'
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
  for (const bad of ['../x', '/x', 'a//b', './a', 'a/./b', 'a/../b', 'a\\b', 'a\nb', 'a\u0000b', 'C:x']) assert.throws(() => contentSha256(readZip(zip([[bad, '1']]))), /zip: /, JSON.stringify(bad))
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

// ---- negative tests of the reader: every archive it can not interpret is refused with a message, never guessed ----
const CD = b => b.readUInt32LE(b.length - 22 + 16)            // offset of the central directory (no archive comment in test archives)
const patched = (b, fn) => { const c = Buffer.from(b); fn(c, CD(c), c.length - 22); return c }
const refuses = (b, re) => assert.throws(() => readZip(b), re)
const two = () => zip([['a.txt', 'alpha', 0], ['b.txt', 'beta'.repeat(50), 8]])

test('zip reader: truncated, empty and trailing-garbage archives are refused', () => {
  const b = two()
  refuses(Buffer.alloc(0), /too short/); refuses(b.subarray(0, b.length - 5), /end of central directory|truncated/); refuses(b.subarray(0, 40), /end of central directory|too short/)
  refuses(Buffer.concat([b, Buffer.from('junk')]), /end of central directory/)
  refuses(Buffer.concat([Buffer.from('x'), Buffer.alloc(30)]), /end of central directory/)
})

test('zip reader: ZIP64, multi-disk, encryption and unknown methods are refused', () => {
  refuses(patched(two(), (c, cd, e) => c.writeUInt16LE(0xffff, e + 10)), /ZIP64/)
  refuses(patched(two(), (c, cd, e) => c.writeUInt32LE(0xffffffff, e + 16)), /ZIP64/)
  refuses(patched(two(), (c, cd, e) => c.writeUInt16LE(1, e + 4)), /multi-disk/)
  refuses(patched(two(), (c, cd) => c.writeUInt16LE(c.readUInt16LE(cd + 8) | 1, cd + 8)), /encrypted/)
  refuses(patched(two(), (c, cd) => c.writeUInt16LE(c.readUInt16LE(cd + 8) | 0x40, cd + 8)), /encrypted/)
  refuses(patched(two(), (c, cd) => c.writeUInt16LE(12, cd + 10)), /unsupported compression/)
  refuses(patched(two(), (c, cd) => c.writeUInt16LE(1, cd + 34)), /multi-disk/)
})

test('zip reader: inconsistent structures are refused (counts, offsets, sizes, CRC, local headers, overlaps)', () => {
  refuses(patched(two(), (c, cd, e) => { c.writeUInt16LE(3, e + 8); c.writeUInt16LE(3, e + 10) }), /bad central directory|outside the directory/)
  refuses(patched(two(), (c, cd, e) => { c.writeUInt16LE(1, e + 8); c.writeUInt16LE(1, e + 10) }), /accounts for/)
  refuses(patched(two(), (c, cd, e) => c.writeUInt32LE(cd + 7, e + 16)), /does not end where/)
  refuses(patched(two(), (c, cd) => c.writeUInt32LE((c.readUInt32LE(cd + 16) ^ 1) >>> 0, cd + 16)), /CRC-32/)
  refuses(patched(two(), (c, cd) => c.writeUInt32LE(2, cd + 24)), /size mismatch|inflate|different sizes/)
  refuses(patched(two(), (c, cd) => c.writeUInt32LE(1e9, cd + 42)), /truncated|bad local header/)
  refuses(patched(two(), (c, cd) => c.writeUInt32LE(c.readUInt32LE(cd + 20) + 100000, cd + 20)), /outside the file|different sizes/)
  refuses(patched(two(), (c, cd) => { const second = cd + 46 + 5; c.writeUInt32LE(0, second + 42) }), /disagrees|overlapping/)
  refuses(patched(two(), (c) => { c.writeUInt16LE(8, 8) }), /disagrees/)                                      // local header method differs from the central one
  refuses(patched(two(), (c) => { c[30] = 'z'.charCodeAt(0) }), /disagrees/)                                   // local name differs
})

test('zip reader: duplicate entries, bad names and encodings are refused', () => {
  refuses(zip([['a', '1', 0], ['a', '2', 0]]), /duplicate entry/)
  for (const bad of ['', '/', './', '../', 'a//b', '.', '..']) if (bad) assert.throws(() => readZip(zip([[bad, '1', 0]])), /zip: /, JSON.stringify(bad))
  refuses(patched(zip([['é.txt', 'x', 0]]), (c, cd) => { c.writeUInt16LE(0, cd + 8); c.writeUInt16LE(0, 6) }), /legacy code page|not flagged UTF-8/)
  refuses(patched(zip([['abcd', 'x', 0]]), (c, cd) => { c[30] = 0xff; c[cd + 46] = 0xff }), /valid UTF-8|disagrees/)
  const ok = zip([['é/ü.txt', 'x', 0]]); assert.equal(readZip(ok)[0].name, 'é/ü.txt')
})

test('zip reader: an archive comment is allowed, a signature inside it is not mistaken for the end record', () => {
  const b = zip([['a', '1', 0]]); const comment = Buffer.concat([Buffer.from([0x50, 0x4b, 0x05, 0x06]), Buffer.alloc(18, 0xff)]); const withComment = Buffer.concat([b, comment])
  withComment.writeUInt16LE(comment.length, b.length - 2)
  assert.deepEqual(readZip(withComment).map(e => e.name), ['a'])
})

test('zip reader: declared sizes above the limits are refused before any inflation', () => {
  refuses(patched(two(), (c, cd) => c.writeUInt32LE(0x40000000, cd + 24)), /larger than|different sizes/)
  const big = patched(zip([['a', 'x'.repeat(100), 8]]), (c, cd) => c.writeUInt32LE(3, cd + 24))
  refuses(big, /inflate|size mismatch/)
})

test('content hash: control characters and an NFC collision are refused (no ambiguity in the line format)', () => {
  assert.throws(() => contentSha256([{ name: 'a\nb', data: Buffer.from('x'), directory: false }]), /invalid path/)
  assert.throws(() => contentSha256([{ name: 'é', data: Buffer.from('1'), directory: false }, { name: 'e\u0301', data: Buffer.from('2'), directory: false }]), /duplicate/)
  assert.throws(() => contentSha256([{ name: 'a/./b', data: Buffer.from('x'), directory: false }]), /invalid path/)
})

// ---- negative tests of the records ----
test('details cannot redefine a structural field', () => {
  const b = buildRecord({ archive: zip(files()), now: NOW })
  for (const k of RESERVED) assert.throws(() => eventRecord({ kind: 'verify', archiveSha256: b.artifact.archiveSha256, now: NOW, details: { matches: true, method: 'm', [k]: 'x' } }), /structural field/, k)
  assert.throws(() => eventRecord({ kind: 'verify', archiveSha256: b.artifact.archiveSha256, now: NOW, details: [] }), /object/)
  const e = eventRecord({ kind: 'verify', archiveSha256: b.artifact.archiveSha256, now: NOW, details: { matches: true, method: 'm' } })
  assert.equal(e.kind, 'verify'); assert.equal(e.createdAt, NOW); assert.deepEqual(validateRecord(e), [])
})

test('validation: real dates, exact fields, coherent counts and lists, unknown fields', () => {
  for (const d of ['2026-02-30T10:00:00Z', '2026-13-01T10:00:00Z', '2026-12-23T25:00:00Z', '2026-12-23', 'yesterday']) assert.equal(isRealDate(d), false, d)
  assert.equal(isRealDate('2026-12-23T10:00:00Z'), true); assert.equal(isRealDate('2028-02-29T00:00:00Z'), true); assert.equal(isRealDate('2027-02-29T00:00:00Z'), false)
  const r = buildRecord({ archive: zip(files()), now: NOW })
  const reseal = o => { const { id, ...b } = o; return { ...b, id: recordId(b) } }       // a forged record with a consistent identifier: only the structural checks can refuse it
  assert.match(validateRecord(reseal({ ...r, createdAt: '2026-02-30T00:00:00Z' })).join(), /createdAt/)
  assert.match(validateRecord(reseal({ ...r, extra: 1 })).join(), /extra: not a field/)
  assert.match(validateRecord(reseal({ ...r, archive: { ...r.archive, entries: r.archive.entries + 1 } })).join(), /archive.entries/)
  assert.match(validateRecord(reseal({ ...r, contentWithoutBuildJson: { ...r.contentWithoutBuildJson, files: 99 } })).join(), /one less/)
  assert.match(validateRecord(reseal({ ...r, contentWithoutBuildJson: { ...r.contentWithoutBuildJson, excluded: [BUILD_JSON, 'extension/package.json'] } })).join(), /excluded/)
  assert.match(validateRecord(reseal({ ...r, contentWithoutBuildJson: { ...r.contentWithoutBuildJson, sha256: r.content.sha256 } })).join(), /can not be equal/)
  assert.match(validateRecord(reseal({ ...r, archive: { ...r.archive, file: '/home/x/a.vsix' } })).join(), /bare file name/)
  assert.match(validateRecord(reseal({ ...r, buildJson: { ...r.buildJson, value: { ...r.buildJson.value, version: '9.9.9' } } })).join(), /buildJson: version/)
  assert.match(validateRecord(reseal({ ...r, declared: 'tests passed' })).join(), /declared/)
  assert.match(validateRecord({ ...r, id: 'XYZ' }).join(), /id: 16 hex/)
})

test('validation of a set: identifiers, file names, versions, dates, one build per archive', () => {
  const b = buildRecord({ archive: zip(files()), now: NOW })
  const ev = (kind, details, now = NOW) => eventRecord({ kind, archiveSha256: b.artifact.archiveSha256, now, details })
  const inst = ev('install', { installedVersion: '1.2.3', client: 'code 1', userData: { unchanged: true } })
  assert.match(validateSet([b, b]).join(), /duplicate identifier|second build/)
  assert.match(validateSet([b, inst], [fileNameOf0(b), 'install-0000000000000000.json']).join(), /does not match the record/)
  assert.deepEqual(validateSet([b, inst], [`build-${b.id}.json`, `install-${inst.id}.json`]), [])
  assert.match(validateSet([b, ev('install', { installedVersion: '1.2.3', client: 'c', userData: { unchanged: true } }, '2026-12-01T00:00:00Z')]).join(), /before its build/)
  assert.match(validateSet([b, ev('publish', { channel: 'm', authorisation: 'x', publishedVersion: '9.9.9' })]).join(), /published version/)
})

test('two registries: a record copied between them keeps its identity; a local set validates alone, without the public one', () => {
  const b = buildRecord({ archive: zip(files()), now: NOW })
  const inst = eventRecord({ kind: 'install', archiveSha256: b.artifact.archiveSha256, now: '2026-12-25T00:00:00Z', details: { installedVersion: '1.2.3', client: 'code 1', userData: { unchanged: true } } })
  const pub = mkdtempSync(join(tmpdir(), 'pub-')), loc = mkdtempSync(join(tmpdir(), 'loc-'))
  try {
    writeRecord(pub, b)
    // copy the public build verbatim into the local registry (bytes of the file, not a rebuild): same id, same file name
    copyFileSync(join(pub, fileNameOf(b)), join(loc, fileNameOf(b)))
    writeRecord(loc, inst)
    const rows = readRecords(loc)
    assert.equal(rows.find(r => r.record.kind === 'build').record.id, b.id)
    assert.deepEqual(validateSet(rows.map(r => r.record), rows.map(r => r.file)), [], 'the local registry is valid by itself (no network, no public registry needed)')
    assert.equal(readFileSync(join(pub, fileNameOf(b)), 'utf8'), readFileSync(join(loc, fileNameOf(b)), 'utf8'))
    // an install event alone, without its build copy, is not valid: the link is required, not assumed
    assert.match(validateSet([inst]).join(), /no build record/)
    // the public registry never receives the install by this validation: kinds are checked by test-deliveries.mjs
  } finally { rmSync(pub, { recursive: true, force: true }); rmSync(loc, { recursive: true, force: true }) }
})
const fileNameOf0 = r => `${r.kind}-${r.id}.json`

test('artifact verification recomputes what the record states; it says nothing about provenance', () => {
  const arc = zip(files()), r = buildRecord({ archive: arc, file: 'a.vsix', now: NOW })
  assert.deepEqual(verifyArtifact(r, arc), [])
  assert.match(verifyArtifact(r, zip(files(buildJson({ commit: 'b'.repeat(40) })))).join(), /differs/)
  assert.match(verifyArtifact(r, zip([...files(), ['extra.txt', 'x']])).join(), /differs/)
  assert.match(verifyArtifact(r, arc.subarray(0, 50)).join(), /can not be read/)
  assert.match(verifyArtifact({ ...r, version: '9.9.9' }, arc).join(), /version/)
  assert.match(verifyArtifact({ kind: 'install' }, arc).join(), /build record/)
})

test('the historical VSIX archives, when present beside the repository, still yield the recorded fingerprints (skipped when absent)', { skip: !process.env.MYRMIND_HISTORICAL_VSIX }, () => {
  for (const [file, expected] of JSON.parse(process.env.MYRMIND_HISTORICAL_VSIX)) {
    const arc = readFileSync(file); const e = readZip(arc)
    assert.equal(archiveSha256(arc), expected.archive); assert.equal(contentSha256(e, [BUILD_JSON]).sha256, expected.withoutBuild)
  }
})
