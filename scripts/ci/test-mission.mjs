// A real mission end to end, in every mode, with a stand-in for the model: files are written in the project, the user or
// a test validates, the mission can be taken up again. Run: node --test scripts/ci/test-mission.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { authorise } from './core/home.mjs'
import { runMission, decide, missions } from '../../app/mission.mjs'
import { confined } from '../../adapters/sandbox.mjs'
import { refused, listing } from '../../adapters/agent.mjs'

const MODES = ['agent', 'subagents', 'squad', 'hive']
const project = () => { const dir = mkdtempSync(join(tmpdir(), 'myrmind-p-')); writeFileSync(join(dir, 'sum.sh'), 'echo $(( $1 - $2 ))\n'); writeFileSync(join(dir, '.env'), 'SECRET_VALUE=abc\n'); authorise(dir); return dir }
const empty = { read: [], files: [], summary: '', lesson: '', blocked: '', tasks: [] }
/** Corrects sum.sh, reviews with a pass, plans one task. */
const answer = seen => ({ schema, prompt }) => {
  seen.push(prompt)
  if (schema.properties.verdict) return { read: [], verdict: 'pass', reasons: 'read the change' }
  if (schema.properties.text) return { read: [], text: 'fine' }
  if (!schema.properties.files) return { read: [], tasks: [{ task: 'fix', title: 'make sum.sh add its two arguments', writeSet: ['sum.sh'], deps: [] }] }
  return { ...empty, files: [{ path: 'sum.sh', content: 'echo $(( $1 + $2 ))\n' }], summary: 'adds', lesson: 'sum.sh takes two numbers' }
}
const fake = seen => [{ id: 'stand-in', backend: 'fake', model: 'none', answer: answer(seen) }]

test('every mode delivers in the project, validated by the test where the sandbox exists', { skip: !confined() }, async () => {
  for (const mode of MODES) {
    const dir = project()
    const seen = []
    const done = await runMission({ workspace: dir, mode, objective: 'make sum.sh add', accesses: fake(seen), test: '[ "$(sh sum.sh 2 3)" = 5 ]' })
    assert.equal(done.status, 'SUCCESS', `${mode} ${done.halted} ${JSON.stringify(done.tasks)}`)
    assert.match(readFileSync(join(dir, 'sum.sh'), 'utf8'), /\+/)
    assert.ok(done.claims.some(c => c.kind === 'result' && c.status === 'validated'), mode)
    assert.ok(done.claims.filter(c => c.kind === 'method').every(c => c.status === 'candidate'), mode)
    assert.ok(!seen.join('').includes('SECRET_VALUE'), `${mode}: a secret file was shown`)
    assert.ok(existsSync(join(dir, '.myrmind', 'core.sqlite')))
  }
})

test('without a test the user decides, and the mission is taken up again where it stood', async () => {
  const dir = project()
  const first = await runMission({ workspace: dir, mode: 'agent', objective: 'make sum.sh add', accesses: fake([]) })
  assert.equal(first.status, 'WAITING_USER', String(first.halted))
  assert.equal(first.tasks[0].state, 'review')
  decide(dir, first.mission, { action: 'refuse', task: 'goal', note: 'not yet' })
  const second = await runMission({ workspace: dir, mission: first.mission, accesses: fake([]) })
  assert.equal(second.tasks[0].revision, 2)
  decide(dir, first.mission, { action: 'accept', task: 'goal' })
  const third = await runMission({ workspace: dir, mission: first.mission, accesses: fake([]) })
  assert.equal(third.status, 'SUCCESS', JSON.stringify(third.tasks))
  assert.equal(missions(dir).length, 1)
})

test('a failing access stops the mission without repeating the call', async () => {
  const dir = project()
  let calls = 0
  const done = await runMission({ workspace: dir, mode: 'agent', objective: 'o', accesses: [{ id: 'broken', backend: 'fake', model: 'none', answer: () => { calls++; throw new Error('provider answered 500') } }] })
  assert.equal(calls, 1)
  assert.match(String(done.halted), /500/)
  assert.notEqual(done.status, 'SUCCESS')
})

test('nothing is written outside the task, nor in files that may hold secrets', () => {
  const dir = project()
  mkdirSync(join(dir, '.git'))
  for (const [path, scope] of [['../x', ['./']], ['.env', ['./']], ['.git/config', ['./']], ['.myrmind/core.sqlite', ['./']], ['other', ['sum.sh']], ['a/key.pem', ['./']]]) assert.ok(refused(dir, path, scope), path)
  assert.equal(refused(dir, 'new/file.js', ['./']), null)
  assert.deepEqual(listing(dir), ['sum.sh'])
})
