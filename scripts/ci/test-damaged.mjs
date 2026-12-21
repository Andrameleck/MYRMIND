// A file of the user that can not be read is never taken for an empty one and written over (issue #39). Fake data in temporary folders.
// Run: node --test scripts/ci/test-damaged.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { authorise } from './core/home.mjs'
import { locate } from '../../app/storage.mjs'
import * as conversations from '../../app/conversations.mjs'
import { readConfig, writeConfig } from '../../app/store.mjs'

function project() {
  const ws = mkdtempSync(join(tmpdir(), 'myrmind-damaged-'))
  authorise(ws)
  conversations.record(ws, { mission: 'm1', title: 'history to keep' })
  return { ws, file: join(locate(ws).dir, 'conversations.json') }
}
const aside = dir => readdirSync(dir).filter(n => n.includes('.damaged-'))

for (const [why, spoil] of [['truncated', t => t.slice(0, 40)], ['empty', () => ''], ['of an unknown shape', () => '{"version":1,"items":{}}'], ['of an unknown version', () => '{"items":[]}']]) {
  test(`a history ${why} is set aside byte for byte, reported, and never written over`, () => {
    const { ws, file } = project()
    const bytes = spoil(readFileSync(file, 'utf8'))
    writeFileSync(file, bytes)
    assert.deepEqual(conversations.list(ws), [])
    conversations.record(ws, { mission: 'm2', title: 'new' })
    const [kept] = conversations.damaged(ws)
    assert.equal(readFileSync(kept, 'utf8'), bytes)
    assert.equal(conversations.list(ws).length, 1)
    assert.equal(conversations.damaged(ws).length, 1, 'a healthy history is not set aside')
  })
}

test('a history from a newer version, or one that can not be opened, stops the operation and stays where it is', () => {
  const newer = project()
  writeFileSync(newer.file, '{"version":99,"items":[]}')
  assert.throws(() => conversations.record(newer.ws, { mission: 'm2' }), /newer version/)
  assert.equal(readFileSync(newer.file, 'utf8'), '{"version":99,"items":[]}')
  const closed = project()
  const other = join(locate(closed.ws).dir, 'conversations.json')
  writeFileSync(other, 'x')
  conversations.list(closed.ws)
  mkdirSync(other)   // a folder where the file should be: the read fails with something else than "absent"
  assert.throws(() => conversations.record(closed.ws, { mission: 'm2' }))
  assert.ok(existsSync(other))
})

test('an unreadable project configuration is an error, not an absent one; writing a new one keeps the old bytes aside', () => {
  const dir = mkdtempSync(join(tmpdir(), 'myrmind-config-'))
  assert.deepEqual(readConfig(dir), {})
  writeFileSync(join(dir, 'config.json'), '{"budget":{"tokens":10')
  assert.throws(() => readConfig(dir), /can not be read/)
  writeConfig(dir, { budget: { tokens: 5 } })
  assert.deepEqual(readConfig(dir), { budget: { tokens: 5 } })
  assert.equal(readFileSync(join(dir, aside(dir)[0]), 'utf8'), '{"budget":{"tokens":10')
})
