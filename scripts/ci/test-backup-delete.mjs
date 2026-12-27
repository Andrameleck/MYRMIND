// The deletion by the person of a backup marked at risk (issue #130, criterion (c) of #18). Fake data only.
// Run: node --test scripts/ci/test-backup-delete.mjs
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { authorise } from './core/home.mjs'

const { marked, remove } = await import('../../app/backups.mjs')
const { locate } = await import('../../app/storage.mjs')
const { hold } = await import('../../app/activity.mjs')
const { analyse, add, emptyIndex } = await import('../../core/backup-risk.mjs')

const SENTINEL = 'sk-FAKE0000000000000000000000'
function project(activations) {
  const workspace = mkdtempSync(join(tmpdir(), 'myrmind-del-'))
  authorise(workspace)
  const dir = locate(workspace).dir
  mkdirSync(dir, { recursive: true })
  for (const [id, content] of Object.entries(activations)) {
    mkdirSync(join(dir, 'backup', 'm1', id, 'sub'), { recursive: true }); mkdirSync(join(dir, 'backup-risk', 'm1'), { recursive: true })
    writeFileSync(join(dir, 'backup', 'm1', id, 'sub', 'file.env'), content)
    writeFileSync(join(dir, 'backup-risk', 'm1', `${id}.json`), JSON.stringify({ ...add(emptyIndex('m1', id), analyse(Buffer.from(content))), finalised: true }))
  }
  const has = id => [existsSync(join(dir, 'backup', 'm1', id, 'sub', 'file.env')), existsSync(join(dir, 'backup-risk', 'm1', `${id}.json`))]
  return { workspace, dir, has }
}

test('only marked activations are offered; listing changes nothing', () => {
  const p = project({ a1: SENTINEL, a2: 'nothing here', a3: SENTINEL })
  assert.deepEqual(marked(p.workspace).map(b => b.activation).sort(), ['a1', 'a3'])
  assert.deepEqual(marked(p.workspace).find(b => b.activation === 'a1').files, ['sub/file.env'])
  for (const id of ['a1', 'a2', 'a3']) assert.deepEqual(p.has(id), [true, true])
})

test('the deletion removes that activation and its index, nothing else, and journals no content and no file name', () => {
  const p = project({ a1: SENTINEL, a2: 'nothing here', a3: SENTINEL })
  remove(p.workspace, 'm1', 'a1')
  assert.deepEqual(p.has('a1'), [false, false]); assert.deepEqual(p.has('a2'), [true, true]); assert.deepEqual(p.has('a3'), [true, true])
  const journal = readFileSync(join(p.dir, 'backup-risk', 'deletions.jsonl'), 'utf8')
  assert.match(journal, /"activation":"a1".*"outcome":"deleted"/)
  assert.ok(!journal.includes('FAKE0000') && !journal.includes('file.env'))
  assert.deepEqual(marked(p.workspace).map(b => b.activation), ['a3'])
})

test('an activation that is not marked, an id that leaves its folder, or a link are refused', () => {
  const p = project({ a1: SENTINEL, a2: 'nothing here' })
  assert.throws(() => remove(p.workspace, 'm1', 'a2'), /not marked/)
  for (const bad of ['..', '../a1', '.deleting', 'a/b', '']) assert.throws(() => remove(p.workspace, 'm1', bad), /not an id/)
  assert.throws(() => remove(p.workspace, '..', 'a1'), /not an id/)
  const elsewhere = mkdtempSync(join(tmpdir(), 'myrmind-else-')); writeFileSync(join(elsewhere, 'keep'), 'x')
  writeFileSync(join(p.dir, 'backup-risk', 'm1', 'a9.json'), JSON.stringify({ ...add(emptyIndex('m1', 'a9'), analyse(Buffer.from(SENTINEL))), finalised: true }))
  symlinkSync(elsewhere, join(p.dir, 'backup', 'm1', 'a9'))
  assert.throws(() => remove(p.workspace, 'm1', 'a9'), /link/)
  assert.ok(existsSync(join(elsewhere, 'keep')))
  assert.deepEqual(p.has('a1'), [true, true]); assert.deepEqual(p.has('a2'), [true, true])
})

test('refused while a mission or another operation works on the data', () => {
  const p = project({ a1: SENTINEL })
  const release = hold(p.dir)
  try { assert.throws(() => remove(p.workspace, 'm1', 'a1'), /working on this data/) } finally { release() }
  assert.deepEqual(p.has('a1'), [true, true])
})

test('a deletion that fails half way is reported, stays listed and can be finished', { skip: process.getuid?.() === 0 || process.platform === 'win32' }, () => {
  const p = project({ a1: SENTINEL, a2: 'nothing here' })
  const locked = join(p.dir, 'backup', 'm1', 'a1', 'sub')
  chmodSync(locked, 0o500)                                   // its file can not be removed
  assert.throws(() => remove(p.workspace, 'm1', 'a1'), /not finished/)
  const [left] = marked(p.workspace)
  assert.equal(left.activation, 'a1'); assert.equal(left.unfinished, true)
  const staged = join(p.dir, 'backup', '.deleting', 'm1', 'a1', 'sub')
  assert.ok(existsSync(join(staged, 'file.env')), 'what remains is kept')
  chmodSync(staged, 0o700)
  remove(p.workspace, 'm1', 'a1')
  assert.deepEqual(marked(p.workspace), []); assert.ok(!existsSync(staged)); assert.deepEqual(p.has('a2'), [true, true])
})
