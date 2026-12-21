// A file of the user that can not be read is never taken for an empty one and written over (issue #39). Fake data in temporary folders.
// Run: node --test scripts/ci/test-damaged.mjs
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, readdirSync, existsSync, rmSync } from 'node:fs'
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
  test(`a history ${why} stays in place and stops every write, until the person decides`, () => {
    const { ws, file } = project()
    const bytes = spoil(readFileSync(file, 'utf8'))
    writeFileSync(file, bytes)
    for (const write of [() => conversations.record(ws, { mission: 'm2' }), () => conversations.rename(ws, 'c', 't'), () => conversations.archive(ws, 'c'), () => conversations.forget(ws, 'c'),
      () => conversations.importLegacy(ws, [{ title: 't', at: 1 }]), () => conversations.list(ws)]) assert.throws(write, conversations.DamagedHistory)
    assert.throws(() => conversations.record(ws, { mission: 'm3' }), conversations.DamagedHistory, 'still stopped the next time')
    assert.equal(readFileSync(file, 'utf8'), bytes)
    assert.deepEqual(conversations.damaged(ws), [file])
    const kept = conversations.reset(ws)
    assert.equal(readFileSync(kept, 'utf8'), bytes)
    conversations.record(ws, { mission: 'm2', title: 'new' })
    assert.equal(conversations.list(ws).length, 1)
    assert.throws(() => conversations.reset(ws), /nothing to start again/, 'a healthy history is never set aside')
  })
}

test('four processes recording at once lose no conversation', async () => {
  const { ws } = project()
  const code = `const c = await import(${JSON.stringify(new URL('../../app/conversations.mjs', import.meta.url).href)}); for (let i = 0; i < 8; i++) c.record(process.argv[1], { mission: process.argv[2] + i, title: 't' })`
  const run = name => new Promise((resolve, reject) => spawn(process.execPath, ['--input-type=module', '-e', code, ws, name], { env: process.env, stdio: ['ignore', 'ignore', 'inherit'] })
    .on('exit', c => c === 0 ? resolve() : reject(new Error(`exit ${c}`))))
  await Promise.all(['a', 'b', 'c', 'd'].map(run))
  assert.equal(conversations.list(ws).length, 33)
})

test('a history from a newer version, or one that can not be opened, stops the operation and stays where it is', () => {
  const newer = project()
  writeFileSync(newer.file, '{"version":99,"items":[]}')
  assert.throws(() => conversations.record(newer.ws, { mission: 'm2' }), /newer version/)
  assert.throws(() => conversations.reset(newer.ws), /newer version/)
  assert.equal(readFileSync(newer.file, 'utf8'), '{"version":99,"items":[]}')
  const closed = project()
  rmSync(closed.file)
  mkdirSync(closed.file)   // a folder where the file should be: the read fails with something else than "absent"
  assert.throws(() => conversations.record(closed.ws, { mission: 'm2' }))
  assert.ok(existsSync(closed.file))
})

test('an unreadable project configuration is an error, and is replaced only on an explicit decision, the old bytes kept', () => {
  const dir = mkdtempSync(join(tmpdir(), 'myrmind-config-'))
  assert.deepEqual(readConfig(dir), {})
  for (const bytes of ['{"budget":{"tokens":10', 'null', '[]']) {
    writeFileSync(join(dir, 'config.json'), bytes)
    assert.throws(() => readConfig(dir), /can not be read/)
    assert.throws(() => writeConfig(dir, { budget: { tokens: 5 } }), /can not be read/)
    assert.equal(readFileSync(join(dir, 'config.json'), 'utf8'), bytes, 'nothing replaced without the decision')
  }
  writeConfig(dir, { budget: { tokens: 5 } }, { replaceDamaged: true })
  assert.deepEqual(readConfig(dir), { budget: { tokens: 5 } })
  assert.equal(readFileSync(join(dir, aside(dir)[0]), 'utf8'), '[]')
})
