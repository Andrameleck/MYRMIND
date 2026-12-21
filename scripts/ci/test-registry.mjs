// The registry of cognitive resources and the measures read from the journal. Run: node --test scripts/ci/test-registry.mjs
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { expand } from '../../core/registry.mjs'
import { eligibility } from '../../core/router.mjs'
import { report, observed, total, cost } from '../../core/measures.mjs'
import { simulate } from '../../sim/run.mjs'
import { replay } from '../../core/engine.mjs'
import { dump } from '../../core/db.mjs'

const MODES = ['agent', 'subagents', 'squad', 'hive']
const registry = (names = ['north', 'south']) => ({
  models: [
    { id: 'big', capabilities: ['code'], contextWindow: 200000, efforts: ['low', 'high'] },
    { id: 'small', capabilities: ['code'], contextWindow: 32000 },
  ],
  accesses: [
    { id: 'by-plan', model: 'big', provider: names[0], adapter: 'scripted', kind: 'subscription', maxParallel: 2, operational: { tools: true, resume: true }, modalities: ['managed', 'native'], security: { sandboxed: true, dataLeaves: true }, quotaUsed: 0.4, efforts: ['low', 'high'],
      estimates: { low: { quality: 0.6, latencyMs: 30000 }, high: { quality: 0.8, latencyMs: 90000 } } },
    { id: 'by-api', model: 'big', provider: names[0], adapter: 'scripted', kind: 'paid_api', maxParallel: 4, contextWindow: 100000, efforts: ['low'],
      price: { currency: 'EUR', input: 0.000002, output: 0.00001 }, security: { dataLeaves: true } },
    { id: 'on-desk', model: 'small', provider: names[1], adapter: 'scripted', kind: 'local', maxParallel: 1, hardware: { memoryMb: 12000 },
      price: { currency: 'EUR', input: 0, output: 0 }, security: { dataLeaves: false } },
  ],
})

test('one model, several accesses, one configuration per effort, and nothing invented', () => {
  const all = expand(registry())
  assert.deepEqual(all.map(r => r.id), ['by-plan.low.managed', 'by-plan.low.native', 'by-plan.high.managed', 'by-plan.high.native', 'by-api.low', 'on-desk'])
  const [plan, native, , , api, desk] = all
  assert.deepEqual([plan.model, api.model, plan.access, api.access], ['big', 'big', 'subscription', 'paid_api'])
  assert.deepEqual([plan.contextWindow, api.contextWindow], [200000, 100000])
  // Tools belong to the modality, not to the access; a client with tools counts as confined only inside the sandbox of MYRMIND.
  assert.ok(native.capabilities.includes('tools') && !plan.capabilities.includes('tools') && !api.capabilities.includes('tools'))
  assert.equal(eligibility({ rights: ['write_paths'] }, native), null)
  assert.match(String(eligibility({ rights: ['write_paths'] }, plan)), /confinement unknown/)
  assert.throws(() => expand({ ...registry(), accesses: [{ ...registry().accesses[2], modalities: ['native'] }] }), /no native tools/)
  assert.ok(!('price' in plan) && !('quotaUsed' in api) && !('quality' in desk) && !('latencyMs' in api), 'unknown stays absent')
  assert.equal(eligibility({}, desk, { noDataLeaves: true }), null)
  assert.match(String(eligibility({}, plan, { noDataLeaves: true })), /leave/)
  assert.match(String(eligibility({}, desk, { hardware: { memoryMb: 8000 } })), /memory/)
  for (const [bad, why] of [[{ accesses: [{ ...registry().accesses[0], model: 'none' }] }, /unknown model/],
    [{ accesses: [{ ...registry().accesses[2], efforts: ['max'] }] }, /no effort/],
    [{ accesses: [{ ...registry().accesses[2], modalities: ['magic'] }] }, /unknown modality/],
    [{ accesses: [{ ...registry().accesses[2], security: { apiKey: 'x' } }] }, /credentials/]]) assert.throws(() => expand({ ...registry(), ...bad }), why)
})

test('no provider is known to the core or the strategies, and renaming them changes nothing', async () => {
  for (const dir of ['core', 'strategies']) for (const file of readdirSync(dir, { recursive: true })) {
    if (!String(file).endsWith('.mjs')) continue
    assert.doesNotMatch(readFileSync(`${dir}/${file}`, 'utf8'), /anthropic|openai|claude|gpt-|gemini|mistral|ollama|codex|deepseek/i, `${dir}/${file}`)
  }
  const run = names => simulate('hive', { seed: 4, params: { registry: registry(names), routing: { policy: 'multi' } } })
  const [a, b] = [await run(['north', 'south']), await run(['east', 'west'])]
  assert.deepEqual(a.metrics, b.metrics)
})

test('every mode goes through the same routing, context, sessions and measures, per configuration', async () => {
  for (const mode of MODES) {
    const run = await simulate(mode, { seed: 2, shape: 'parallel', params: { registry: registry(), routing: { policy: 'adaptive' }, sessions: 'hybrid' } })
    const count = type => run.journal.filter(e => e.type === type).length
    const made = report(run.journal)
    for (const type of ['routing.decided', 'context.built', 'session.used']) assert.equal(count(type), made.modelCalls, `${mode} ${type}`)
    assert.ok(Object.keys(observed(run.journal)).every(name => expand(registry()).some(r => r.id === name)), mode)
    assert.deepEqual(made.sources, { simulated: made.modelCalls })
    assert.deepEqual(dump(replay(run.journal)), dump(run.engine.db))
    assert.deepEqual(made, report((await simulate(mode, { seed: 2, shape: 'parallel', params: { registry: registry(), routing: { policy: 'adaptive' }, sessions: 'hybrid' } })).journal), 'reproducible')
  }
})

test('the efforts of one access share its limit', async () => {
  const one = registry()
  one.accesses = [{ ...one.accesses[0], maxParallel: 1 }]
  const run = await simulate('subagents', { seed: 2, shape: 'parallel', params: { registry: one } })
  assert.equal(run.metrics.peakCalls, 1)
})

test('an unknown measure stays unknown, and unlike things are not added', async () => {
  assert.deepEqual(total([1, undefined]), { value: null, known: 1, missing: 1 })
  assert.deepEqual(total([undefined]), { value: null, known: null, missing: 1 })
  assert.deepEqual(total([]), { value: 0, known: 0, missing: 0 })
  const silent = await simulate('agent', { seed: 2, params: { registry: registry() } }, { world: { usageKnown: false } })
  const none = report(silent.journal)
  assert.equal(none.tokens.big.input.value, null)
  assert.equal(none.efficiency.tokens.big.input, null)
  assert.equal(none.duration.executionMs.value, null)
  const run = await simulate('agent', { seed: 2, params: { registry: registry() } })
  const made = report(run.journal)
  assert.ok(made.tokens.big.input.value > 0 && made.tokens.big.reasoning.value === null && made.tokens.big.providerContext.value === null)
  // The plan says no price: its calls have no cost, so the money per accepted task is not stated.
  assert.ok(made.unpricedCalls > 0 && made.hardware === null && made.efficiency.energyJ === null)
  assert.equal(cost(/** @type {any} */ ({ usage: { input: 10 }, resource: { price: { input: 1, output: 1 }, currency: 'EUR' } })), null)
  assert.deepEqual(made.quota['by-plan'].unknown, { value: null, known: null, missing: made.quota['by-plan'].unknown.missing })
  const spread = report((await simulate('subagents', { seed: 3, shape: 'parallel', params: { registry: registry() } }, { world: { coordinationFactor: 1 } })).journal)
  assert.ok(spread.categories.organisational.modelCalls > 0 && spread.categories.organisational.tokens.big.input.value > 0)
  assert.deepEqual(cost(/** @type {any} */ ({ usage: { input: 10, output: 0 }, resource: { price: { input: 2, output: 3 }, currency: 'EUR' } })), { amount: 20, currency: 'EUR', source: 'estimated' })
})

test('a route names a configuration and says why the others were not taken', async () => {
  const run = await simulate('agent', { seed: 2, params: { registry: registry(), routing: { policy: 'multi' }, constraints: { noDataLeaves: true } } })
  const decisions = run.journal.filter(e => e.type === 'routing.decided').map(e => e.payload)
  assert.ok(decisions.every(d => d.resource === 'on-desk' && d.rejected.length === 5))
})
