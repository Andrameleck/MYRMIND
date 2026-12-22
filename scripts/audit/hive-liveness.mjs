// Issue #37: how a HIVE mission ends when time passes as in production. No real model, no network: a stand-in model with a chosen duration per call, the real engine, the real sandbox.
// TIME is scaled, not the engine: `Date.now` and `setTimeout` are replaced by a clock K times faster (K = --k), starting at a chosen instant, so that the engine's own wall-clock logic
// (30 s evaluation slots, one-second idle waits, leases) behaves as in production, only quicker. Real I/O (a shell check) is not scaled, so it appears K times longer than it was:
// the report carries both durations. Nothing of the engine is modified: with --engine you can run the same script on a throwaway copy of it.
//
//   node scripts/audit/hive-liveness.mjs --out file.jsonl [--engine <root>] [--k 50] [--starts 48] [--step 7300] [--scenarios sum,plain,three] [--durations 0.5,10,60]
//
// One JSON line per mission: its start instant (and phase inside the 30 s slot), scenario, duration of a model call, status, tasks left open, agents, activations, idle waits (population
// evaluations), time of the first activation and of the end, in virtual milliseconds.
import { mkdtempSync, writeFileSync, appendFileSync, mkdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, dirname } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? d : process.argv[i + 1] }
const ENGINE = resolve(arg('engine', join(dirname(fileURLToPath(import.meta.url)), '..', '..')))
const K = Number(arg('k', 50)), STARTS = Number(arg('starts', 48)), STEP = Number(arg('step', 7300))
const SCENARIOS = arg('scenarios', 'sum,plain,three').split(','), DURATIONS = arg('durations', '0.5,10,60').split(',').map(x => x === 'emp' ? x : Number(x)), OUT = resolve(arg('out', 'hive-liveness.jsonl'))
const BASE = Date.parse('2027-03-01T00:00:00Z') - (Date.parse('2027-03-01T00:00:00Z') % 30000)

// ---- virtual time
const realNow = Date.now.bind(Date), realSetTimeout = globalThis.setTimeout.bind(globalThis)
let origin = { real: realNow(), virtual: BASE }
Date.now = () => origin.virtual + K * (realNow() - origin.real)
let timers = 0 // timers armed by the engine (waits of the runtime, adapters): a proxy for the iterations of its idle loop
globalThis.setTimeout = (fn, ms, ...rest) => { timers++; return realSetTimeout(fn, Math.max(0, Number(ms) || 0) / K, ...rest) }
const restart = at => { origin = { real: realNow(), virtual: at } }
const sleep = ms => new Promise(r => globalThis.setTimeout(r, ms)) // virtual milliseconds

// ---- the engine, imported AFTER the clock is replaced
process.env.MYRMIND_HOME = mkdtempSync(join(tmpdir(), 'hive-live-home-'))
const { runMission, open } = await import(pathToFileURL(join(ENGINE, 'app', 'mission.mjs')).href)
const { choose, ensureStore } = await import(pathToFileURL(join(ENGINE, 'app', 'storage.mjs')).href)
const authorise = dir => { choose(dir, 'project', { git: 'private' }); return ensureStore(dir) }

const empty = { read: [], files: [], summary: 'done', lesson: '', blocked: '', tasks: [] }
const SCENARIO = {
  // as scripts/audit/hive-epoch-sweep.mjs (issue #35): one task, the first delivery is wrong, the second is right
  sum: { files: { 'sum.sh': 'echo $(( $1 - $2 ))\n' }, objective: 'make sum.sh add', plan: [{ task: 'fix', title: 'fix sum', writeSet: ['sum.sh'], deps: [] }], deliver: (n, f) => n === 1 ? 'echo $(( $1 * $2 ))\n' : 'echo $(( $1 + $2 ))\n' },
  // one task, right first time: no refusal, no repair
  plain: { files: { 'sum.sh': 'echo $(( $1 - $2 ))\n' }, objective: 'make sum.sh add', plan: [{ task: 'fix', title: 'fix sum', writeSet: ['sum.sh'], deps: [] }], deliver: () => 'echo $(( $1 + $2 ))\n' },
  // the model never delivers the right file: waiting does not help, the end is the task's own failure (no solution within the rules and the attempts allowed)
  never: { files: { 'sum.sh': 'echo $(( $1 - $2 ))\n' }, objective: 'make sum.sh add', plan: [{ task: 'fix', title: 'fix sum', writeSet: ['sum.sh'], deps: [] }], deliver: () => 'echo $(( $1 * $2 ))\n', verdict: 'fail' },
  // the same, with a budget too small for the work: the end is the budget's, not the runtime's patience
  budget: { files: { 'sum.sh': 'echo $(( $1 - $2 ))\n' }, objective: 'make sum.sh add', plan: [{ task: 'fix', title: 'fix sum', writeSet: ['sum.sh'], deps: [] }], deliver: () => 'echo $(( $1 + $2 ))\n', run: { budget: { maxModelCalls: 1 } } },
  // three tasks, the plan is NOT approved automatically: the mission waits for a person, which no amount of patience changes
  approval: { files: { 'a.sh': 'echo 0\n', 'b.sh': 'echo 0\n', 'c.sh': 'echo 0\n' }, objective: 'make a.sh, b.sh and c.sh print their letter',
    plan: ['a', 'b', 'c'].map(x => ({ task: `t-${x}`, title: `make ${x}.sh print ${x}`, writeSet: [`${x}.sh`], deps: [] })), deliver: (n, f, path) => `echo ${path[0]}\n`, run: { approval: 'always' } },
  // a task that depends on one which is never delivered right: the second can never start (an impossible dependency reached through a failure; a cyclic plan is refused by the engine, which keeps the goal as one task)
  chain: { files: { 'a.sh': 'echo 0\n', 'b.sh': 'echo 0\n' }, objective: 'make a.sh and b.sh print their letter',
    plan: [{ task: 't-a', title: 'make a.sh print a', writeSet: ['a.sh'], deps: [] }, { task: 't-b', title: 'make b.sh print b', writeSet: ['b.sh'], deps: ['t-a'] }], deliver: () => 'echo wrong\n', verdict: 'fail' },
  // (retained as it ran) two tasks that wait for each other: the engine refuses the cycle and keeps the goal as one task, so this is a goal never reached, not an impossible dependency: no draw of any agent can start either (a dependency that can never be met)
  cycle: { files: { 'a.sh': 'echo 0\n', 'b.sh': 'echo 0\n' }, objective: 'make a.sh and b.sh print their letter',
    plan: [{ task: 't-a', title: 'make a.sh print a', writeSet: ['a.sh'], deps: ['t-b'] }, { task: 't-b', title: 'make b.sh print b', writeSet: ['b.sh'], deps: ['t-a'] }], deliver: (n, f, path) => `echo ${path[0]}\n` },
  // three independent tasks: room for more than one agent
  three: { files: { 'a.sh': 'echo 0\n', 'b.sh': 'echo 0\n', 'c.sh': 'echo 0\n' }, objective: 'make a.sh, b.sh and c.sh print their letter',
    plan: ['a', 'b', 'c'].map(x => ({ task: `t-${x}`, title: `make ${x}.sh print ${x}`, writeSet: [`${x}.sh`], deps: [] })), deliver: (n, f, path) => `echo ${path[0]}\n` },
}
// 'emp': the duration of each call is drawn (seeded by the start index) from the 81 real calls the bench journalled (scripts/audit/call-durations.json)
const EMPIRICAL = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'call-durations.json'), 'utf8')).seconds
const rng = seed => { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }
const model = (sc, durationMs, seed = 1) => { let delivered = 0; const rand = rng(seed)
  return async ({ schema, prompt }) => {
    await sleep(durationMs === 'emp' ? EMPIRICAL[Math.floor(rand() * EMPIRICAL.length)] * 1000 : durationMs)
    const p = schema.properties
    if (p.verdict) return { read: [], verdict: sc.verdict ?? 'pass', reasons: sc.verdict === 'fail' ? 'wrong result' : 'ok' }
    if (p.text) return { read: [], text: 'ok' }
    if (p.directives && !p.files && !p.tasks) return { read: [], summary: 'ok', directives: [] }
    if (!p.files) return { read: [], tasks: sc.plan }
    delivered++
    const may = /This task may write: ([^\n]*?)\.\s/.exec(prompt)?.[1]?.split(',').map(s => s.trim()) ?? Object.keys(sc.files)
    const path = may[0] ?? Object.keys(sc.files)[0]
    return { ...empty, files: [{ path, content: sc.deliver(delivered, sc.files, path) }] }
  } }

mkdirSync(dirname(OUT), { recursive: true })
let n = 0
for (const name of SCENARIOS) for (const durationS of DURATIONS) for (let i = 0; i < STARTS; i++) {
  const sc = SCENARIO[name], start = BASE + 30000 * 1000 + i * STEP // far from the other bases, any phase inside the 30 s slot
  const dir = mkdtempSync(join(tmpdir(), 'hive-live-ws-'))
  for (const [f, s] of Object.entries(sc.files)) writeFileSync(join(dir, f), s)
  authorise(dir)
  restart(start)
  const t0 = Date.now(), r0 = realNow()
  let status = null, error = null, cause = null
  timers = 0
  try { const res = await runMission({ workspace: dir, mode: 'hive', approval: 'never', ...(sc.run ?? {}), objective: sc.objective, accesses: [{ id: 'a', backend: 'fake', model: 'none', answer: model(sc, durationS === 'emp' ? 'emp' : durationS * 1000, i + 1) }] }); cause = res.cause ?? null; status = res.status ?? (res.halted ? `HALTED:${JSON.stringify(res.halted).slice(0, 120)}` : 'OPEN') } catch (e) { error = String(e.message ?? e).slice(0, 200) }
  const t1 = Date.now(), real = realNow() - r0
  const events = open(dir).events()
  const count = t => events.filter(e => e.type === t).length
  const started = events.filter(e => e.type === 'activation.started')
  const tasks = events.filter(e => e.type === 'task.accepted').length
  const closed = events.find(e => e.type === 'mission.closed')
  // cumulative time with no call in flight between the first call and the end (virtual ms)
  const spans = events.filter(e => e.type === 'activation.finished').map(f => { const a = started.find(x => x.payload?.activation === f.payload?.activation); return a ? [Number(a.at), Number(f.at)] : null }).filter(Boolean).sort((x, y) => x[0] - y[0])
  let busy = 0, cursor = -Infinity
  for (const [a, b] of spans) { busy += Math.max(0, b - Math.max(a, cursor)); cursor = Math.max(cursor, b) }
  const idleMs = started[0] ? Math.max(0, t1 - Number(started[0].at) - busy) : null
  appendFileSync(OUT, `${JSON.stringify({ n: ++n, scenario: name, durationS, start, phaseMs: start % 30000, status, error, accepted: tasks, planned: sc.plan.length, agents: count('agent.created'), activations: started.length,
    evaluations: count('population.evaluated'), cause: cause ?? closed?.payload?.cause ?? null, waits: timers, idleMs, calls: started.filter(a => a.payload?.kind !== 'deterministic').length, firstActivationMs: started[0] ? Number(started[0].at) - t0 : null, endMs: t1 - t0, realMs: real, k: K })}\n`)
}
console.error(`${n} missions written to ${OUT}`)
process.exit(0)
