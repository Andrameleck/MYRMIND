import './core/isolate.mjs'
// What an agent is told when it reads: why a file is not shown, which reading is its last, and what a check wrote that the
// project does not have. Fake backend only: no model.
// Run: node --test scripts/ci/test-readings.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runMission } from './core/mission.mjs'
import { authorise } from './core/home.mjs'
import { confined } from '../../adapters/sandbox.mjs'

const empty = { read: [], files: [], tasks: [], summary: '', lesson: '', blocked: '', check: '', text: 'ok' }
function project() {
  const workspace = mkdtempSync(join(tmpdir(), 'ws-'))
  mkdirSync(join(workspace, 'dist'))
  writeFileSync(join(workspace, 'dist', 'out.js'), 'built\n')
  writeFileSync(join(workspace, '.env'), 'X=1\n')
  authorise(workspace, 'external')
  return workspace
}
async function work(workspace, answers) {
  const prompts = [], events = []
  const answer = ({ prompt, schema }) => {
    if (!schema.properties.files) return { read: [], text: 'ok', verdict: 'pass', reasons: 'ok' }
    prompts.push(prompt)
    return { ...empty, ...answers[Math.min(prompts.length - 1, answers.length - 1)] }
  }
  const done = await runMission({ workspace, mode: 'agent', objective: 'write note.txt', approval: 'never', modality: 'managed', onEvent: e => events.push(e), accesses: [{ id: 'fk', backend: 'fake', model: 'm', answer }] })
  return { done, prompts, events }
}

test('a file that does not exist, one that is withheld and one in a folder not read are not told apart by guesswork', async () => {
  const { prompts } = await work(project(), [{ read: ['src/tokens.css', '.env', 'dist/out.js', '../outside'] }, { files: [{ path: 'note.txt', content: 'done\n' }], summary: 'done' }])
  assert.match(prompts[1], /--- src\/tokens\.css\n\(no such file: it does not exist in the project\)/)
  assert.match(prompts[1], /--- \.env\n\(withheld: a file that may hold secrets is never shown\)/)
  assert.match(prompts[1], /--- dist\/out\.js\n\(not shown: it is in a folder that is not read/)
  assert.match(prompts[1], /--- \.\.\/outside\n\(not a plain path of the project\)/)
  assert.doesNotMatch(prompts[1], /X=1|built/)
})

test('the last reading is announced, and a delivery never made for lack of readings is said as such, not as the same result twice', async () => {
  const { prompts, events } = await work(project(), [{ read: ['a.txt'] }])
  assert.doesNotMatch(prompts[1], /last reading/)
  assert.match(prompts[2], /This was your last reading/)
  const said = JSON.stringify(events)
  assert.match(said, /used its 3 answers reading and delivered nothing; it still asked for: a\.txt/)
  assert.doesNotMatch(said, /same result was handed in again/i)
})

test('what a check wrote in its copy is said to be absent from the project, to the person and in the report', { skip: !confined() && 'no sandbox here' }, async () => {
  const workspace = project()
  const { prompts, events } = await work(workspace, [{ files: [{ path: 'note.txt', content: 'done\n' }], summary: 'done', check: 'echo x > generated.css && test -f note.txt' }])
  assert.ok(prompts.length)
  assert.ok(!existsSync(join(workspace, 'generated.css')), 'the copy is discarded')
  assert.ok(events.some(e => e.type === 'warning' && /not kept in your project: generated\.css/.test(e.text)), JSON.stringify(events.filter(e => e.type === 'warning')))
})
