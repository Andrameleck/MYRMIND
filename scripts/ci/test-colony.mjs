// The launcher of the colony with scripted agents: real hive tools, no model.
import assert from 'node:assert'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { architect, effortOf, inspect, pick, run } from '../../forum/colony.mjs'
import { hiveTools } from '../../forum/hive.mjs'
import { locked } from '../../forum/lock.mjs'

const models = [{ id: 'claude-sonnet', provider: 'claude', model: 's', tier: 2 }, { id: 'codex-sol', provider: 'codex', model: 'g', tier: 2 }]
assert.equal(pick(models, { level: 'medium' }, models[0]).provider, 'codex')
assert.equal(pick([models[0]], { level: 'expert' }, models[0]).id, 'claude-sonnet')
assert.equal(effortOf({ level: 'simple', failures: [] }), 'low')
assert.equal(effortOf({ level: 'medium', failures: ['x'] }), 'high')

async function scenario(tasks, behave) {
  const cwd = mkdtempSync(join(tmpdir(), 'colony-'))
  const dir = join(cwd, '.forum')
  mkdirSync(dir)
  const tools = who => hiveTools({ dir, agent: who, locked, roles: [] })
  const id = /opened thread (\S+)/.exec(await tools('orchestrator').hive_create[2]({ title: 't', goal: 'g', done_when: 'd', tasks }))[1]
  let together = 0, most = 0
  const start = async job => {
    most = Math.max(most, ++together)
    const t = tools(job.model.provider), mine = { hive: id, as: job.name }
    await behave(job, {
      next: () => t.hive_next[2]({ ...mine, model: job.model.id, task: job.ticket.id }),
      deliver: () => { writeFileSync(join(cwd, job.ticket.files[0]), job.name); return t.hive_done[2]({ ...mine, task: job.ticket.id, summary: 'done', how_to_check: 'read' }) },
      check: verdict => t.hive_check[2]({ ...mine, task: job.ticket.id, verdict, evidence: 'seen', ran: 'node --test' }),
    })
    together--
    return { code: 0 }
  }
  const result = await run({ cwd, id, models, start })
  const hive = JSON.parse(readFileSync(join(cwd, '.scratch', id, 'hive.json'), 'utf8'))
  rmSync(cwd, { recursive: true, force: true })
  return { result, hive, most }
}
const honest = verdict => async (job, a) => {
  assert.doesNotMatch(await a.next(), /^HIVE DONE/)
  await (job.kind === 'build' ? a.deliver() : a.check(verdict(job)))
}
const task = (id, over = {}) => ({ id, title: id, files: [`${id}.js`], ...over })

// Independent tickets run together, a dependent one waits, the checker is from the other provider.
let r = await scenario([task('a'), task('b'), task('c', { after: ['a', 'b'] })], honest(() => 'pass'))
assert.ok(r.result.done, JSON.stringify(r.result.left))
assert.equal(r.result.agents, 6)
assert.ok(r.most >= 2)
for (const t of r.hive.tasks) assert.notEqual(r.result.results.find(x => x.ticket === t.id && x.kind === 'check').model, r.result.results.find(x => x.ticket === t.id && x.kind === 'build').model)

// Same files: one at a time.
r = await scenario([task('a', { files: ['x.js'] }), task('b', { files: ['x.js'] })], honest(() => 'pass'))
assert.ok(r.result.done)

// Rejected once, rebuilt with more reasoning; rejected twice, the colony stops and says so.
let n = 0
r = await scenario([task('a')], honest(() => n++ ? 'pass' : 'fail'))
assert.ok(r.result.done)
assert.deepEqual(r.result.results.filter(x => x.kind === 'build').map(x => x.effort), ['medium', 'high'])
r = await scenario([task('a'), task('b', { after: ['a'] })], honest(() => 'fail'))
assert.equal(r.result.done, false)
assert.deepEqual(r.result.left.map(t => t.why), ['rejected twice', 'blocked'])

// An agent that ends without delivering is replaced once, then the colony stops.
r = await scenario([task('a')], async (job, a) => { await a.next() })
assert.equal(r.result.agents, 2)
assert.equal(r.result.left[0].why, 'agents ended without delivering')
// The architect turns a request into a hive; without tickets, its questions come back.
const cwd = mkdtempSync(join(tmpdir(), 'colony-'))
const planner = async job => {
  assert.equal(job.role, 'architect')
  await hiveTools({ dir: join(cwd, '.forum'), agent: 'orchestrator', locked, roles: [] }).hive_create[2]({ title: 'p', goal: 'g', done_when: 'd', tasks: [task('a')] })
  return { said: 'planned' }
}
const plan = await architect({ cwd, request: 'do a', models, start: planner })
assert.match(JSON.parse(readFileSync(join(cwd, '.scratch', plan.id, 'hive.json'), 'utf8')).goal, /request-1\.md/)
assert.equal(readFileSync(join(cwd, plan.request), 'utf8'), 'do a\n')
assert.equal((await architect({ cwd, request: 'vague', models, start: async () => ({ said: '1. which?' }) })).id, null)
assert.equal((await inspect({ cwd, id: plan.id, models, start: async job => ({ said: job.prompt.includes('request-1.md') ? 'PASS' : 'no' }) })).said, 'PASS')
rmSync(cwd, { recursive: true, force: true })
console.log('PASS colony')
