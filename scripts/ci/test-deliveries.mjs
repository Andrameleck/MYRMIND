// The public delivery registry (deliveries/): every record is structurally valid, named after its content, of an allowed kind, consistent as a set, and free of private-looking strings.
// A passing test does not make a record fit to publish: a person reads it first (deliveries/README.md). The private-string scan is a heuristic that complements that reading, it does not replace it.
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, existsSync } from 'node:fs'
import { validateSet } from '../delivery/records.mjs'

const dir = new URL('../../deliveries/', import.meta.url)
// The registry must exist and hold at least one record: a missing directory or an empty one is a failure, never a silent success. The number of records is NOT fixed: the registry grows.
assert.ok(existsSync(dir), 'deliveries/ is missing')
const files = readdirSync(dir).filter(f => f.endsWith('.json')).sort()
assert.ok(files.length > 0, 'deliveries/ holds no record')
const texts = files.map(f => readFileSync(new URL(f, dir), 'utf8'))
const records = texts.map(t => JSON.parse(t))
const PRIVATE = [/\/home\//, /\/mnt\//, /\/Users\//, /[A-Za-z]:\\/, /\/tmp\//, /[\w.+-]+@[\w-]+\.[a-z]{2,}/i, /token|secret|passw|api[_-]?key|BEGIN [A-Z ]*PRIVATE/i]

test('public registry: present, non-empty, README beside the records', () => {
  assert.ok(files.length > 0)
  assert.ok(existsSync(new URL('README.md', dir)), 'deliveries/README.md is missing')
})
test('public records: structurally valid as a set, named after their content', () => {
  assert.deepEqual(validateSet(records, files), [])
})
test('public records: only build, publish and verify (installations and user-data checks are local)', () => {
  for (const r of records) assert.ok(['build', 'publish', 'verify'].includes(r.kind), `${r.kind} does not belong in the public registry`)
})
test('public records: no private-looking string, no publication without a public reference', () => {
  texts.forEach((t, i) => { for (const re of PRIVATE) assert.ok(!re.test(t), `${files[i]} matches ${re}`) })
  // Only the SHAPE of the reference is checked. A GitHub URL does not show that the authorisation exists, was given by the right person, or covers this artifact: a person checks it.
  for (const r of records.filter(x => x.kind === 'publish')) assert.match(r.authorisation, /^https:\/\/github\.com\//, 'a publication record cites a public reference of the authorisation')
})
