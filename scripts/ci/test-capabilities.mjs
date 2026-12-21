// The defect of stage 0 of the benchmark, reproduced, and what must hold after it: a task that needs to look around or run a check is not
// refused in the managed modality, since the engine does both; a need that no configuration offers is said once, with its reasons, and
// nothing is widened. A stand-in plays the real organisational answer of the stage (anonymised: the task, its files, the old `tools` flag).
// Run: node --test scripts/ci/test-capabilities.mjs
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { open } from '../../app/mission.mjs'
import { runMission } from './core/mission.mjs'
import { expand } from '../../core/registry.mjs'
import { route, eligibility } from '../../core/router.mjs'
import { OPERATIONS, MATRIX, operationsOf } from '../../core/operations.mjs'
import { authorise } from './core/home.mjs'

const project = () => { const dir = mkdtempSync(join(tmpdir(), 'myrmind-cap-')); writeFileSync(join(dir, 'sum.sh'), 'echo $(( $1 - $2 ))\n'); authorise(dir); return dir }
const empty = { read: [], files: [], summary: 'done', lesson: '', blocked: '', tasks: [] }

/** The answers seen at stage 0: one task with its files, flagged as needing tools; then the work, a check, a pass. */
const stageZero = (task = { task: 'fix-sum', title: 'Make sum.sh add: replace the subtraction, then run the check', writeSet: ['sum.sh'], deps: [], tools: true }, log = []) => o => {
  const p = o.prompt
  log.push(p.slice(0, 40))
  if (/Break the objective/.test(p)) return { read: [], tasks: [task] }
  if (/To change files, give in "files"/.test(p)) return { ...empty, files: [{ path: 'sum.sh', content: 'echo $(( $1 + $2 ))\n' }], check: '[ "$(sh sum.sh 2 3)" = 5 ]' }
  if (/verdict/.test(p) || o.schema?.properties?.verdict) return { read: [], verdict: 'pass', reasons: 'the check passed' }
  if (o.schema?.properties?.directives) return { read: [], summary: '', directives: [] }
  return { read: [], text: 'No remark.' }
}
const access = answer => [{ id: 'm1', backend: 'fake', model: 'm', effort: 'low', modalities: ['managed'], answer }]

for (const mode of ['agent', 'subagents', 'squad', 'hive']) {
  test(`${mode}: the stage-0 answer reaches production in the managed modality, with a fixed routing`, async () => {
    const dir = project()
    const done = await runMission({ workspace: dir, mode, objective: 'make sum.sh add', approval: 'never', routing: { policy: 'fixed', fixed: 'm1.low' }, modality: 'managed', sessions: 'stateless',
      budget: { tokens: 400000, maxModelCalls: 12, maxActivations: 40, maxConcurrent: 2 }, accesses: access(stageZero()) })
    assert.match(readFileSync(join(dir, 'sum.sh'), 'utf8'), /\+/, `${mode}: the work was produced (${done.status}; ${JSON.stringify(done.tasks?.map(t => t.state))})`)
    assert.ok(!['FAILED'].includes(done.status), `${mode} ended ${done.status}`)
  })
}

test('the matrix keeps native tools, engine operations, and what no modality offers apart', () => {
  assert.deepEqual(operationsOf('managed'), ['read', 'write', 'check', 'knowledge.read', 'knowledge.write'])
  for (const o of ['shell', 'search']) assert.ok(!operationsOf('managed').includes(o) && operationsOf('native').includes(o))
  for (const o of ['network', 'external']) for (const m of ['managed', 'hybrid', 'native']) assert.ok(!operationsOf(m).includes(o), `${o} is never offered (${m})`)
  assert.deepEqual(Object.keys(MATRIX).sort(), [...OPERATIONS].sort())
})

test('a need that the engine performs is admissible; a need that no modality offers is not, and says why', () => {
  const resources = expand({ models: [{ id: 'm', capabilities: ['code'], contextWindow: 100000 }], accesses: [{ id: 'a', model: 'm', provider: 'p', adapter: 'a', kind: 'private', maxParallel: 1 }] })
  assert.equal(route({ kind: 'cognitive', operations: ['read', 'check'] }, resources).resource, 'a')
  const refused = route({ kind: 'cognitive', operations: ['shell', 'network'] }, resources)
  assert.equal(refused.resource, null)
  assert.match(refused.rejected[0].why, /missing operation: shell, network/)
  // the native tools stay a separate capability: asking for them is still refused in managed, not silently dropped
  assert.match(eligibility({ capabilities: ['tools'] }, resources[0]) ?? '', /missing capability: tools/)
})

test('a task whose need is not offered is journaled once with its reasons, blocks the mission, and widens nothing', async () => {
  const dir = project()
  const log = []
  const done = await runMission({ workspace: dir, mode: 'subagents', objective: 'make sum.sh add', approval: 'never', routing: { policy: 'fixed', fixed: 'm1.low' }, modality: 'managed',
    accesses: access(stageZero({ task: 'fetch', title: 'Download a dataset, then fix sum.sh', writeSet: ['sum.sh'], deps: [], needs: ['network'] }, log)) })
  assert.equal(readFileSync(join(dir, 'sum.sh'), 'utf8'), 'echo $(( $1 - $2 ))\n', 'nothing was written without a configuration that can do it')
  assert.equal(done.status, 'BLOCKED')
  const events = open(dir).events().filter(e => e.type === 'task.unplaceable')
  assert.equal(events.length, 1, 'said once, not asked again and again')
  assert.match(events[0].payload.reason, /missing operation: network/)
  assert.deepEqual(events[0].payload.requirements.operations, ['network'])
  assert.equal(done.measures.modelCalls, 1, 'no further call was made for a task that nobody can do')
})
