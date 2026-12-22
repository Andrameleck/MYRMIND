// Issue #37: the patience of the runtime is sized on the occasions the policy has to act (epochs), not on turns of the loop.
// What is proved here: the probability the policy derives is the one `choose` realises; the runtime spends a budget of patience per epoch without action, stops at the
// stated risk or at the explicit time bound, tells inactivity (mission left open, resumable) from structural absence (mission closed with its cause), is cut short by a new event,
// and leaves the policies that do not size their patience (SOLO, DELEGATION, TEAM) on their historical wait.
// Run: node --test scripts/ci/test-hive-patience.mjs
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { setup } from './core/setup.mjs'
import { createRuntime } from '../../core/runtime.mjs'
import { choose, activationProbability, receptivity } from '../../strategies/hive/agent.mjs'
import { profile, CLASSES } from '../../strategies/hive/profiles.mjs'
import { PATIENCE, hive } from '../../strategies/hive/index.mjs'

const EPOCH = 30000
const signals = (v = 0) => ({ urgency: 0, opportunity: v, exploration: 0, uncertainty: 0, error: 0, activity: 0, validation: 0, failure: 0, maintenance: 0 })
const candidate = (cls, v) => ({ class: cls, action: 'produce', key: `produce:${cls}`, signals: signals(v), fit: 0.5, cost: 0.1, risk: 0, novelty: 1 })

test('the probability of an action derived by the policy is the one the draws realise (and is not the receptivity: rest keeps its weight)', () => {
  const cases = [
    ['generalist', [candidate('build', 0.5)]],
    ['builder', [candidate('build', 0.5), candidate('verify', 0.7), candidate('explore', 0.3)]],
    ['verifier', [candidate('verify', 0.9), candidate('help', 0.2)]],
  ]
  for (const [name, list] of cases) {
    const agent = { id: `agent-${name}`, profile: profile(name, 0) }
    const q = activationProbability(agent, list)
    const N = 20000
    let acted = 0
    for (let e = 0; e < N; e++) if (choose(agent, list, 0, `epoch-${e}`)) acted++
    const sigma = Math.sqrt(q * (1 - q) / N)
    assert.ok(Math.abs(acted / N - q) < 4 * sigma + 1e-9, `${name}: derived ${q.toFixed(4)}, drawn ${(acted / N).toFixed(4)}`)
  }
  const generalist = { id: 'g', profile: profile('generalist', 0) }
  const one = [candidate('build', 0.5)]
  assert.ok(activationProbability(generalist, one) < receptivity(0.5, 0.5), 'rest competes with the action: acting is less likely than being receptive')
  assert.equal(activationProbability(generalist, []), 0)
})

/** A runtime around a stand-in policy that only says how patient to be. */
function idle({ q, extra = {}, hooks = {} }) {
  const s = setup({ tasks: [{}] })
  const { clock } = s
  const budget = -Math.log(PATIENCE.risk)
  const calls = { next: 0, propose: 0 }
  const policy = { propose: () => {
    calls.propose++
    const now = clock.now()
    return { commands: [], activations: [], waiting: true, patience: { id: `e${Math.floor(now / EPOCH)}`, until: (Math.floor(now / EPOCH) + 1) * EPOCH, cost: q > 0 ? -Math.log(1 - q) : budget / PATIENCE.grace, budget, maxMs: PATIENCE.maxMs, structural: q === 0, ...extra } }
  } }
  const adapter = { next: async () => { calls.next++; return null }, probe: () => 'unknown', cancel() {}, observe: () => null }
  const runtime = createRuntime({ engine: s.engine, adapter, policy, mission: 'm', ...hooks })
  return { s, calls, drive: () => runtime.drive(), clock }
}

test('a constant probability q of acting: the runtime waits n = ceil(ln(risk) / ln(1 - q)) epochs, then leaves the mission open as inactive', async () => {
  for (const q of [0.5, 0.2, 0.15]) {
    const t = idle({ q })
    const result = await t.drive()
    const n = Math.ceil(Math.log(PATIENCE.risk) / Math.log(1 - q))
    assert.equal(result.status, 'SUSPENDED')
    assert.equal(result.cause, 'inactivity')
    assert.equal(result.epochs, n, `q = ${q}`)
    assert.ok(result.residualRisk <= PATIENCE.risk + 1e-12)
    assert.ok(result.elapsedMs <= n * EPOCH, 'it waits for epochs, not longer')
    assert.equal(t.s.view().status ?? null, null, 'the mission is not closed: it can be taken up again')
    assert.equal(t.calls.next, 0, 'a virtual clock is moved on, not waited for')
  }
})

test('the explicit time bound holds when the risk is not reached: the residual risk is reported', async () => {
  const t = idle({ q: 0.005 })
  const result = await t.drive()
  assert.equal(result.status, 'SUSPENDED')
  assert.equal(result.cause, 'inactivity')
  assert.ok(result.elapsedMs <= PATIENCE.maxMs + EPOCH && result.elapsedMs >= PATIENCE.maxMs - EPOCH, `elapsed ${result.elapsedMs}`)
  assert.ok(result.residualRisk > PATIENCE.risk, 'the bound was reached before the risk: it says so')
})

test('structural absence: nothing admissible for the whole grace closes the mission with its cause, not as inactivity', async () => {
  const t = idle({ q: 0 })
  const result = await t.drive()
  assert.equal(result.cause, 'structural')
  assert.equal(result.epochs, PATIENCE.grace)
  assert.ok(['BLOCKED', 'FAILED', 'PARTIAL'].includes(result.status))
  assert.equal(t.s.view().status, result.status)
  const closed = t.s.engine.events().filter(e => e.type === 'mission.closed')
  assert.equal(closed.length, 1)
  assert.equal(closed[0].payload.cause, 'structural')
})

test('a new event during the wait (a person answering, a stop) ends the period: the patience starts again', async () => {
  let answered = false
  const t = idle({ q: 0.5 })
  const advance = t.clock.advance
  let waits = 0
  t.clock.advance = to => { advance(to); if (!answered && ++waits === 4) { answered = true; t.s.ok('task.propose', 'engine', { task: 'late', title: 'a person added work', criteria: [] }) } }
  const reference = idle({ q: 0.5 })
  const plain = await reference.drive()
  const cut = await t.drive()
  assert.ok(t.calls.propose > reference.calls.propose, 'the period started again: more epochs were evaluated than without the event')
  assert.ok(answered)
  assert.ok(cut.epochs >= 1 && cut.epochs <= plain.epochs, 'the new period is counted from the event')
  assert.equal(cut.status, 'SUSPENDED')
})

test('a suspension for inactivity loses nothing and repeats nothing: the mission can be driven again and the journal only grows by what was decided', async () => {
  const t = idle({ q: 0.5 })
  const first = await t.drive()
  const events = t.s.engine.events().length
  const second = await t.drive()
  assert.equal(first.cause, 'inactivity')
  assert.equal(second.cause, 'inactivity')
  const notes = t.s.engine.events().filter(e => e.type === 'plan.noted' && e.payload.kind === 'suspended')
  assert.equal(notes.length, 2, 'each suspension keeps its reason in the journal, once')
  assert.equal(t.s.engine.events().length, events + 1, 'resuming adds nothing but the reason of the next suspension')
  assert.equal(notes[0].payload.cause, 'inactivity')
  assert.match(notes[0].payload.reason, /probability of observing this succession of epochs without any activation/)
  assert.match(notes[0].payload.reason, /not the probability that an agent acts later/)
  assert.equal(t.s.view().tasks.length, 1)
})

test('a policy that does not size its patience keeps the historical wait (turns of the loop): SOLO, DELEGATION and TEAM are not affected', async () => {
  const s = setup({ tasks: [{}] })
  let propose = 0
  let next = 0
  const policy = { propose: () => { propose++; return { commands: [], activations: [], waiting: true } } }
  const adapter = { next: async () => { next++; return null }, probe: () => 'unknown', cancel() {}, observe: () => null }
  const result = await createRuntime({ engine: s.engine, adapter, policy, mission: 'm' }).drive()
  assert.equal(next, 40, 'the 40 turns of before')
  assert.equal(result.cause, undefined)
  assert.ok(propose >= 41)
  const { team } = await import('../../strategies/team/index.mjs').catch(() => ({}))
  for (const name of ['team', 'delegation']) {
    const source = await import('node:fs').then(fs => fs.readFileSync(new URL(`../../strategies/${name}/index.mjs`, import.meta.url), 'utf8'))
    assert.ok(!/patience/.test(source), `${name} does not size a patience`)
  }
  void team
})

test('patience: false keeps the historical wait even for a policy that sizes its own (what the experimental references were recorded with)', async () => {
  const s = setup({ tasks: [{}] })
  let next = 0
  const policy = { propose: () => ({ commands: [], activations: [], waiting: true, patience: { id: 'x', until: 1, cost: 1, budget: 2, maxMs: 1, structural: false } }) }
  const adapter = { next: async () => { next++; return null }, probe: () => 'unknown', cancel() {}, observe: () => null }
  await createRuntime({ engine: s.engine, adapter, policy, mission: 'm', patience: false }).drive()
  assert.equal(next, 40)
})

/** What the runtime sees: the policy's commands are carried out, then it is asked again. */
function settled(s) {
  const policy = hive({ estimate: 1000, model: 'x' })
  let plan = policy.propose(s.view(), s.engine)
  for (let i = 0; i < 8 && plan.commands?.length; i++) { plan.commands.forEach(c => s.run(c.type, c.author, c.payload)); plan = policy.propose(s.view(), s.engine) }
  return plan
}

/** One agent, one task that waits, and a request for help nobody can answer: no agent can act, yet time will move the mission (the request expires, then goes up to the person). */
function stuck() {
  const s = setup({ agents: ['a', 'b'], tasks: [{}] })
  s.ok('agent.sleep', 'engine', { agent: 'b' })
  const token = s.lease('t1', 'a')
  s.ok('task.block', 'a', { task: 't1', token, reason: 'needs advice' })
  s.ok('message.send', 'a', { to: 'b', intent: 'REQUEST', thread: 'th', task: 't1', replyExpected: true, content: 'help', ttlMs: 90000 })
  return s
}

test('with no agent able to act, a pending expiry makes the wait free and bounded by it: it is not an absence', () => {
  const s = stuck()
  const plan = settled(s)
  assert.equal(plan.waiting, true)
  assert.equal(plan.patience.probability, 0)
  assert.equal(plan.patience.structural, false, 'time can still move it')
  assert.equal(plan.patience.cost, 0)
  const expires = s.engine.db.prepare("SELECT expires FROM messages WHERE intent = 'REQUEST'").get().expires
  assert.ok(plan.patience.until <= Number(expires), 'it wakes no later than the expiry')
})

test('once nothing is pending and nothing can act, the absence is structural; the mission goes up to the person instead of closing when one is there', async () => {
  const s = stuck()
  s.clock.advance(s.clock.now() + 200000)
  s.ok('message.sweep', 'engine', {})
  const plan = settled(s)
  assert.equal(plan.patience.structural, true, 'the request has expired and nothing else can happen')
  const adapter = { next: async () => null, probe: () => 'unknown', cancel() {}, observe: () => null }
  const closed = await createRuntime({ engine: s.engine, adapter, policy: hive({ estimate: 1000, model: 'x' }), mission: 'm' }).drive()
  assert.equal(closed.cause, 'structural')
  assert.equal(s.engine.events().filter(e => e.type === 'mission.closed').at(-1).payload.cause, 'structural')
})

test('the classes the probability is derived for are those of the profiles', () => assert.deepEqual(CLASSES, ['explore', 'build', 'verify', 'wiki', 'help']))

// ---- Issue #37, last checks (structural block, combined costs, several agents, changes between epochs) ----

/** A stand-in policy whose probability of an action follows a script, one value per epoch (the last one repeats). `due` is a time-driven event pending (a lease or a request about to expire). */
function scripted(qs, { due = null, maxMs = PATIENCE.maxMs } = {}) {
  const s = setup({ tasks: [{}] })
  const budget = -Math.log(PATIENCE.risk)
  const first = Math.floor(s.clock.now() / EPOCH)
  const seen = []
  const policy = { propose: () => {
    const now = s.clock.now()
    const e = Math.floor(now / EPOCH)
    const q = qs[Math.min(e - first, qs.length - 1)]
    const pending = q === 0 && due !== null && due > now ? due : null
    seen.push({ epoch: e - first, q })
    return { commands: [], activations: [], waiting: true, patience: { id: `e${e}`, until: pending === null ? (e + 1) * EPOCH : Math.min((e + 1) * EPOCH, pending), cost: q > 0 ? -Math.log(1 - q) : pending === null ? budget / PATIENCE.grace : 0, budget, maxMs, structural: q === 0 && pending === null, probability: q } }
  } }
  const adapter = { next: async () => null, probe: () => 'unknown', cancel() {}, observe: () => null }
  return { s, seen, drive: () => createRuntime({ engine: s.engine, adapter, policy, mission: 'm' }).drive() }
}

test('a stretch with nothing admissible, then the possibility to act again, is not a structural block (the grace counts consecutive epochs only)', async () => {
  // Two epochs without anything to do, one where someone could act, two without again: never PATIENCE.grace in a row.
  const t = scripted([0, 0, 0.5, 0, 0, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5])
  const result = await t.drive()
  assert.equal(result.status, 'SUSPENDED')
  assert.equal(result.cause, 'inactivity')
  assert.equal(t.s.view().status ?? null, null)
})

test('the possibility to act spent earlier does not shorten the grace of a structural block: three epochs in a row are needed, whatever came before', async () => {
  // Two epochs at q = 0.89 (cost 2.2 each, 4.4 of 4.6), then nothing admissible: before the correction the grace was cut short to one epoch by what had been spent.
  const t = scripted([0.89, 0.89, 0, 0, 0, 0])
  const result = await t.drive()
  assert.equal(result.cause, 'structural')
  assert.equal(t.seen.filter(x => x.q === 0).length >= PATIENCE.grace, true, 'the three epochs of grace were waited')
  assert.equal(result.epochs, 2 + PATIENCE.grace)
  assert.ok(result.residualRisk > PATIENCE.risk, 'the chance spent is reported, not mixed with the grace')
})

test('the possibility to act after a stretch of nothing admissible is not met by a closure: the chance starts from what it had', async () => {
  const t = scripted([0.89, 0.89, 0, 0.5, 0.5, 0.5, 0.5])
  const result = await t.drive()
  assert.equal(result.cause, 'inactivity', 'a single epoch of nothing admissible is not a block')
  assert.equal(t.s.view().status ?? null, null)
})

test('a true structural block: nothing admissible, nothing pending, for the whole grace', async () => {
  const t = scripted([0])
  const result = await t.drive()
  assert.equal(result.cause, 'structural')
  assert.equal(result.epochs, PATIENCE.grace)
  assert.ok(result.elapsedMs <= PATIENCE.grace * EPOCH)
})

test('a lease or a request expiring beyond the time bound: the wait is free up to the bound, then the mission is left open (not closed as structural)', async () => {
  const t = scripted([0], { due: 1000 + 10 * 60000, maxMs: 120000 })
  const result = await t.drive()
  assert.equal(result.status, 'SUSPENDED')
  assert.equal(result.cause, 'inactivity')
  assert.ok(result.elapsedMs >= 120000 && result.elapsedMs <= 120000 + EPOCH, `waited ${result.elapsedMs} ms`)
  assert.equal(result.residualRisk, 1, 'nothing was spent: the wait was for an event, not for a chance')
  assert.equal(t.s.view().status ?? null, null)
})

test('a lease or a request expiring within the bound: the runtime is woken at the expiry, not later, and the epochs before it cost nothing', async () => {
  const t = scripted([0], { due: 1000 + 45000 })
  const result = await t.drive()
  assert.equal(result.cause, 'structural', 'once the expiry has passed with nothing else to happen, the absence is structural')
  assert.equal(result.epochs, 2 + PATIENCE.grace, 'the epochs up to the expiry were free (2), then the grace (3)')
})

test('an activation refused for a reason that is not the budget keeps the historical wait and the usual end: no structural cause', async () => {
  const s = setup({ tasks: [{}] })
  let next = 0
  const policy = { propose: () => ({ commands: [], activations: [{ agent: 'ghost', task: 't1', action: 'produce', model: 'x', estimate: 1 }], waiting: true,
    patience: { id: 'x', until: s.clock.now() + EPOCH, cost: 0.1, budget: 4.6, maxMs: 1e9, structural: false, probability: 0.1 } }) }
  const adapter = { next: async () => { next++; return null }, probe: () => 'unknown', cancel() {}, observe: () => null, start() {} }
  const result = await createRuntime({ engine: s.engine, adapter, policy, mission: 'm' }).drive()
  assert.equal(result.cause, undefined, 'a refusal is not a structural block')
  assert.ok(result.refusals?.length >= 1)
  assert.equal(next, 40, 'the refusals keep the historical wait of the loop')
  assert.ok(!s.engine.events().some(e => e.type === 'mission.closed' && e.payload.cause))
})

test('an activation refused for the budget ends as BUDGET_EXHAUSTED, never as inactivity or structural', async () => {
  const s = setup({ tasks: [{}, {}], budget: { maxActivations: 1 } })
  s.lease('t1', 'a'); s.start('used', 'a', 't1'); s.finish('used')
  const policy = { propose: () => ({ commands: [], activations: [{ agent: 'b', task: 't2', action: 'produce', model: 'x', estimate: 1 }], waiting: true,
    patience: { id: 'x', until: s.clock.now() + EPOCH, cost: 0.1, budget: 4.6, maxMs: 1e9, structural: false, probability: 0.1 } }) }
  const adapter = { next: async () => null, probe: () => 'unknown', cancel() {}, observe: () => null, start() {} }
  const result = await createRuntime({ engine: s.engine, adapter, policy, mission: 'm' }).drive()
  assert.equal(result.status, 'BUDGET_EXHAUSTED', JSON.stringify(result.refusals))
  assert.equal(result.cause, undefined)
})

test('the residual risk is the product of the probabilities of no action over the epochs waited, even when the population and the candidates change from one epoch to the next', async () => {
  const qs = [0.3, 0.1, 0.5, 0.05, 0.4, 0.6, 0.2, 0.7, 0.3, 0.8]
  const t = scripted(qs)
  const result = await t.drive()
  const product = qs.slice(0, result.epochs).reduce((p, q) => p * (1 - q), 1)
  assert.ok(Math.abs(result.residualRisk - product) < 1e-9, `${result.residualRisk} against ${product}`)
  assert.ok(result.residualRisk <= PATIENCE.risk)
  const before = qs.slice(0, result.epochs - 1).reduce((p, q) => p * (1 - q), 1)
  assert.ok(before > PATIENCE.risk, 'it stopped at the first epoch that reached the risk, not later')
})

test('several agents: the probability that someone acts is 1 - prod(1 - q), against the draws of all of them (independent), and it changes with the population', () => {
  const list = [candidate('build', 0.5), candidate('verify', 0.7)]
  const agents = ['p1', 'p2', 'p3'].map((id, i) => ({ id, profile: profile(['generalist', 'builder', 'verifier'][i], 0) }))
  for (const n of [1, 2, 3]) {
    const group = agents.slice(0, n)
    const qs = group.map(a => activationProbability(a, list))
    const expected = 1 - qs.reduce((rest, q) => rest * (1 - q), 1)
    const N = 20000
    let someone = 0
    for (let e = 0; e < N; e++) if (group.some(a => choose(a, list, 0, `epoch-${e}`))) someone++
    const sigma = Math.sqrt(expected * (1 - expected) / N)
    assert.ok(Math.abs(someone / N - expected) < 4 * sigma + 1e-9, `${n} agents: derived ${expected.toFixed(4)}, drawn ${(someone / N).toFixed(4)}`)
  }
})

test('with every agent asleep and work open, the policy wakes one within the grace: the absence of an agent awake is not taken for a block', () => {
  const s = setup({ agents: [], tasks: [{}] })
  for (const [a, name] of [['a', 'generalist'], ['b', 'builder']]) { s.ok('agent.create', 'engine', { agent: a, role: 'peer', profile: profile(name, 0) }); s.ok('agent.sleep', 'engine', { agent: a }) }
  const policy = hive({ estimate: 1000, model: 'x' })
  let structuralRun = 0, longest = 0, woke = false
  for (let epoch = 0; epoch < 12 && !woke; epoch++) {
    let plan = policy.propose(s.view(), s.engine)
    for (let i = 0; i < 8 && plan.commands?.length; i++) { plan.commands.forEach(c => s.run(c.type, c.author, c.payload)); plan = policy.propose(s.view(), s.engine) }
    if (s.view().agents.some(a => a.state !== 'dormant')) { woke = true; break }
    structuralRun = plan.patience?.structural ? structuralRun + 1 : 0
    longest = Math.max(longest, structuralRun)
    s.clock.advance(s.clock.now() + EPOCH)
  }
  assert.ok(woke, 'an agent was woken')
  assert.ok(longest < PATIENCE.grace, `the policy said structural for ${longest} epochs in a row before waking one (grace ${PATIENCE.grace})`)
})
