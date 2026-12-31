// Managed delivery on the host filesystem: Windows paths must use native directory
// handling while model-supplied project paths keep their portable '/' notation.
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { authorise } from './core/home.mjs'
import { runMission } from './core/mission.mjs'
import { stateDir } from '../../app/mission.mjs'

const original = Buffer.from('original contents\nwith another line\n')
const changedPath = 'src/deep/value.txt', createdPath = 'generated/nested/result.txt'
function project() {
  const dir = mkdtempSync(join(tmpdir(), 'myrmind-agent-paths-'))
  mkdirSync(join(dir, 'src', 'deep'), { recursive: true })
  writeFileSync(join(dir, changedPath), original)
  authorise(dir)
  return dir
}
const edit = workspace => runMission({ workspace, mission: 'path-check', mode: 'agent', objective: 'replace an existing nested file and create a nested file',
  approval: 'never', modality: 'managed', accesses: [{ id: 'fixture', backend: 'fake', model: 'none', answer: ({ schema }) => schema.properties.files
    ? { read: [], files: [{ path: changedPath, content: 'updated\n' }, { path: createdPath, content: 'created\n' }], summary: 'updated both files', lesson: '', blocked: '', tasks: [] }
    : { read: [], text: 'ok' } }] })

test('Managed delivery preserves the exact original before replacing a nested file and creates nested output directories', async () => {
  const dir = project()
  const done = await edit(dir)
  assert.equal(done.status, 'WAITING_USER', done.halted)
  assert.equal(readFileSync(join(dir, changedPath), 'utf8'), 'updated\n')
  assert.equal(readFileSync(join(dir, createdPath), 'utf8'), 'created\n')
  const copies = join(stateDir(dir), 'backup', 'path-check')
  const activations = readdirSync(copies)
  assert.equal(activations.length, 1)
  assert.deepEqual(readFileSync(join(copies, activations[0], changedPath)), original)
  assert.equal(existsSync(join(copies, activations[0], createdPath)), false, 'a newly created file has no previous bytes to back up')
  const risk = JSON.parse(readFileSync(join(stateDir(dir), 'backup-risk', 'path-check', `${activations[0]}.json`), 'utf8'))
  assert.equal(risk.mission, 'path-check', 'the risk index records the mission name rather than a host path')
  assert.equal(risk.finalised, true)
  assert.equal(risk.files, 1)
})

test('a backup directory that cannot be created stops the delivery before the existing file is changed', async () => {
  const dir = project()
  writeFileSync(join(stateDir(dir), 'backup'), 'a file blocks the backup directory\n')
  const done = await edit(dir)
  assert.equal(done.status, 'FAILED')
  assert.match(done.halted, /ENOTDIR|EEXIST/)
  assert.deepEqual(readFileSync(join(dir, changedPath)), original)
  assert.equal(existsSync(join(dir, createdPath)), false)
})
