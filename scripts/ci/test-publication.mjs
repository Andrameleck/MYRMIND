// What a publication refuses (scripts/publication.mjs), and that nothing but a person starts one. No network.
// Run: node --test scripts/ci/test-publication.mjs
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { decide, differences, inspect } from '../publication.mjs'

const asked = { version: '1.2.3', commit: 'abc', skills: 'def', changelog: '# Changelog\n\n## 1.2.3\n- x\n' }
function unzipped({ manifest = {}, build = {}, extra = {} } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'pub-'))
  const all = {
    'extension/package.json': JSON.stringify({ publisher: 'Andrameleck', name: 'curia', version: '1.2.3', ...manifest }),
    'extension/engine/build.json': JSON.stringify({ version: '1.2.3', commit: 'abc', dirty: false, skills: 'def', ...build }),
    ...extra
  }
  for (const [path, text] of Object.entries(all)) { mkdirSync(dirname(join(dir, path)), { recursive: true }); writeFileSync(join(dir, path), text) }
  return dir
}

test('a package that is what was asked for has no problem', () => assert.deepEqual(inspect(unzipped(), asked), []))

test('another identifier, version, commit, tree, skills or changelog is refused', () => {
  for (const [change, want] of [
    [{ manifest: { name: 'myrmind' } }, /identifier/], [{ manifest: { version: '1.2.4' } }, /not 1\.2\.3/],
    [{ build: { commit: 'other' } }, /built from other/], [{ build: { dirty: true } }, /uncommitted/], [{ build: { skills: 'head' } }, /pinned/]
  ]) assert.match(inspect(unzipped(change), asked).join(), want)
  assert.match(inspect(unzipped(), { ...asked, changelog: '## 1.2.2\n' }).join(), /changelog/)
})

test('keys, settings of a machine and databases are not shipped', () => {
  for (const f of ['extension/engine/keys.env', 'extension/.env', 'extension/.myrmind/a', 'extension/engine/core.sqlite-wal', 'extension/conversations.json'])
    assert.match(inspect(unzipped({ extra: { [f]: 'x' } }), asked).join(), /must not be shipped/, f)
})

test('a published version is never published again, and another content under it is an error', () => {
  const same = unzipped(), other = unzipped({ extra: { 'extension/new.js': 'x' } })
  assert.deepEqual(differences(same, unzipped()), [])
  assert.deepEqual(differences(same, other), ['extension/new.js'])
  assert.equal(decide('1.2.3', ['1.2.3'], () => []), 'published')
  assert.throws(() => decide('1.2.3', ['1.2.3'], () => ['extension/new.js']), /another content/)
  assert.throws(() => decide('1.2.3', ['1.10.0'], () => []), /older/)
  assert.equal(decide('1.2.10', ['1.2.9', '0.4.1'], () => []), 'new')
})

test('publication starts by hand only, tries by default, and only its last job may ask for a token', () => {
  const yml = readFileSync(new URL('../../.github/workflows/publish.yml', import.meta.url), 'utf8')
  assert.match(yml, /^on:\n  workflow_dispatch:\n    inputs:/m)
  assert.doesNotMatch(yml, /^  (push|pull_request|schedule|release|workflow_run):/m)
  assert.match(yml, /type: boolean\n        default: false/)
  assert.equal(yml.match(/id-token: write/g).length, 1)
  assert.ok(yml.indexOf('id-token: write') > yml.indexOf('\n  publish:\n'))
  assert.doesNotMatch(yml, /VSCE_PAT|--pat|--skip-duplicate|git tag/)
})
