// The simulator: the four modes run on the same engine, a seed gives the same journal, faults are survived, and no
// organisation is given an advantage by default. Stochastic results say nothing about real models.
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { simulate, compare } from '../../sim/run.mjs'
import { replay } from '../../core/engine.mjs'
import { dump } from '../../core/db.mjs'
import { MODES } from '../../strategies/rules.mjs'

/** What must hold at every step of any journal. */
function checkJournal({ journal, options }) {
  const flying = new Map()
  let spent = 0
  let reserved = 0
  const passed = new Set()
  for (const e of journal) {
    const p = e.payload
    if (e.type === 'activation.started') {
      assert.ok(spent + reserved + p.estimate <= options.budget.tokens, 'admitted over budget')
      assert.ok(![...flying.values()].some(a => a.agent === p.agent), 'two calls for one agent')
      flying.set(p.activation, p)
      reserved += p.estimate
      assert.ok(flying.size <= (e.mode === 'agent' ? 1 : options.budget.maxConcurrent), 'too many calls')
    }
    if (e.type === 'activation.finished') {
      reserved -= flying.get(p.activation).estimate
      spent += p.charged
      flying.delete(p.activation)
    }
    if (e.type === 'task.accepted') { assert.ok(p.proof.evidence.length); passed.add(p.task) }
    if (e.type === 'mission.closed' && p.status === 'SUCCESS') assert.equal([...passed].filter(t => t !== 'final-check').length, options.tasks)
  }
  return flying.size
}

for (const mode of MODES) {
  test(`${mode}: same seed, same journal; the replay rebuilds the same state`, async () => {
    const one = await simulate(mode, { seed: 5 })
    const two = await simulate(mode, { seed: 5 })
    assert.equal(one.journalHash, two.journalHash)
    assert.notEqual((await simulate(mode, { seed: 6 })).journalHash, one.journalHash)
    assert.equal(one.metrics.rejectedCommands, 0)
    assert.deepEqual(dump(replay(one.journal)), dump(one.engine.db))
    assert.equal(checkJournal(one), 0)
  })

  test(`${mode}: failures, hangs, unknown usage and a small budget keep the invariants`, async () => {
    for (let seed = 1; seed <= 25; seed++) {
      const run = await simulate(mode, { seed, peerShare: 0.2, budget: { tokens: seed % 2 ? 90000 : 400000 } },
        { world: { errorRate: 0.15, hangRate: 0.1, usageKnown: seed % 3 !== 0 } })
      checkJournal(run)
      assert.notEqual(run.metrics.status, undefined)
      assert.deepEqual(dump(replay(run.journal)), dump(run.engine.db))
      run.engine.close()
    }
  })
}

test('with neutral hypotheses no mode succeeds more or costs less: only time differs', async () => {
  const rows = await compare({ seeds: 20, params: { messaging: false, debate: false } })
  for (const key of ['declared', 'correct', 'wrong', 'weightedTokens']) assert.equal(new Set(rows.map(r => r[key])).size, 1, key)
  assert.ok(rows.find(r => r.mode === 'agent').minutes > rows.find(r => r.mode === 'squad').minutes)
})

test('every effect of knowledge and communication is a hypothesis: null by default, and measurable when set', async () => {
  const { DEFAULT_WORLD } = await import('../../adapters/scripted.mjs')
  const names = ['d', 'repeatGain', 'reuseGain', 'misledPenalty', 'helpGain', 'contextSaving', 'maintenanceTokens']
  for (const name of names) assert.equal(DEFAULT_WORLD[name], 0, name)
  const total = async (world, key, extra = {}) => (await compare({ seeds: 12, shape: 'repetitive', wrongNotes: 2, ...extra }, world)).reduce((n, r) => n + r[key], 0)
  const base = { correct: await total({}, 'correct'), tokens: await total({}, 'weightedTokens'), revisions: await total({}, 'revisions') }
  assert.ok(await total({ reuseGain: 3 }, 'revisions') < base.revisions, 'reuse of methods')
  assert.ok(await total({ repeatGain: 3 }, 'revisions') < base.revisions, 'fewer repeated errors')
  assert.ok(await total({ misledPenalty: 3 }, 'revisions') > base.revisions, 'outdated notes mislead')
  assert.ok(await total({ contextSaving: 0.1 }, 'weightedTokens') < base.tokens, 'less context')
  assert.ok(await total({ maintenanceTokens: 3000 }, 'weightedTokens') > base.tokens, 'upkeep has a cost')
  // With the wiki off, the hypotheses have nothing to act on.
  assert.equal(await total({ reuseGain: 3, contextSaving: 0.1, misledPenalty: 3 }, 'revisions', { params: { wiki: false } }), await total({}, 'revisions', { params: { wiki: false } }))
})
