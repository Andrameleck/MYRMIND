// What a mission really consumed, read from its journal. Raw measures first, each with where it comes from; a measure
// that is not there stays unknown (null) and is counted as missing, never as zero. Tokens of different encodings and
// money of different currencies are never added. Each dimension has its own indicator: there is no single score.
import { summarise } from './value.mjs'
import { WEIGHTS, weigh } from './resources.mjs'
import { INPUT_CLASSES, estimateTokens } from './composition.mjs'

export const SOURCES = ['measured', 'declared', 'estimated', 'simulated']
export const TOKENS = ['input', 'output', 'reasoning', 'cacheRead', 'cacheWrite', 'providerContext']
export const HARDWARE = ['gpuMs', 'peakMemoryMb', 'energyJ']
export const CATEGORIES = { produce: 'cognitive', explore: 'cognitive', repair: 'cognitive', verify: 'validation', integrate: 'validation',
  organize: 'organisational', discuss: 'organisational', reply: 'organisational', consolidate: 'documentary' }

/**
 * The vocabulary of costs of ADAPTIVE (§ costs) and where each term is read in this engine. A term with no counterpart says so: it is missing, not zero.
 * Measures that are not the same unit are never added: tokens by encoding, money by currency, quota by unit, time, hardware.
 */
export const COST_VOCABULARY = {
  rawTokens: { adaptive: 'raw input / output tokens', core: 'report().tokens[encoding].input|output' },
  hiddenTokens: { adaptive: 'reasoning / cache tokens', core: 'report().tokens[encoding].reasoning|cacheRead|cacheWrite' },
  weightedTokens: { adaptive: 'tokens weighted by an explicit policy', core: 'report().weightedTokens — always with its policy (id and coefficients); per encoding, plus a total that is an internal budget figure, not a physical measure' },
  money: { adaptive: 'real money', core: 'report().money[currency] (measured when the provider says it, else estimated from a price; unknown otherwise)' },
  quota: { adaptive: 'subscription quotas', core: 'report().quota[access][unit]' },
  time: { adaptive: 'time, latency', core: 'report().duration (elapsed, latency, execution, queue, task waiting, tools)' },
  hardware: { adaptive: 'local hardware / energy', core: 'report().hardware (gpuMs, peakMemoryMb, energyJ), local calls only' },
  contextControlled: { adaptive: 'context built by MYRMIND', core: 'report().contextAdded (its own estimate)' },
  contextProvider: { adaptive: 'context added by the provider', core: 'report().tokens[encoding].providerContext' },
}

/** The cost categories of ADAPTIVE, by the action of a call. Context construction is not an action: it is `contextAdded` of the calls. */
export const COST_CATEGORY = { produce: 'production', explore: 'production', repair: 'repairs', verify: 'verification', integrate: 'verification',
  organize: 'coordination', discuss: 'coordination', reply: 'coordination', steer: 'coordination', decide: 'coordination', split: 'coordination', consolidate: 'capitalisation' }
/** An action that is not listed stays `unknown`: it is never filed as production by default.
 *  Producing again a task whose revision is past the first is a repair, whatever the call is named: the revision says it, so that no organisation can hide its repairs under production. */
export const costCategory = (action, revision = null) => (action === 'produce' && typeof revision === 'number' && revision > 1) ? 'repairs' : own(COST_CATEGORY, action) ?? 'unknown'

/** The weighting policy applied to tokens. Weighted tokens are only meaningful with it; summed across tokenizers they are an internal budget figure, not a physical measure. */
export const WEIGHT_POLICY = { id: 'myrmind-weights-1', coefficients: WEIGHTS }
/** Weighted tokens of a call under a named policy; null (unknown, never 0) as soon as the provider did not say input and output. */
export const weightedTokens = (call, policy = WEIGHTS) => weigh(call.usage, policy)

/** A sum that does not pretend: `value` is null as soon as one term is missing, `known` is what was seen. */
export function total(values) {
  const seen = values.filter(v => typeof v === 'number')
  const known = seen.reduce((a, b) => a + b, 0)
  return { value: seen.length === values.length ? known : null, known: seen.length || !values.length ? known : null, missing: values.length - seen.length }
}
const each = (keys, calls, of) => Object.fromEntries(keys.map(k => [k, total(calls.map(c => of(c, k)))]))
// A key is data (a task can be called `constructor`): the groups sit in an object with no prototype, so no inherited property can be taken for a group.
const groups = (items, key) => items.reduce((all, x) => ((all[key(x)] ??= []).push(x), all), /** @type {Record<string, any[]>} */ (Object.create(null)))
/** What a table says about a key that is data, not a property of the table. */
const own = (table, key) => typeof key === 'string' && Object.hasOwn(table, key) ? table[key] : undefined
const total_ = total
const per = (sum, n) => sum.value === null || !n ? null : sum.value / n
/** Tokens of model calls, one set per encoding: they are not the same unit. */
const byEncoding = (list, keys) => Object.fromEntries(Object.entries(groups(list, c => c.resource?.encoding ?? c.model))
  .map(([encoding, same]) => [encoding, each(keys, same, (c, k) => c.usage?.[k])]))

/** One record per call, as raw as the journal has it. */
export function calls(events) {
  const resources = events.find(e => e.type === 'mission.created')?.payload.params.resources ?? []
  const found = new Map()
  for (const e of events) {
    const p = e.payload
    if (e.type === 'activation.started') found.set(p.activation, { activation: p.activation, agent: p.agent, task: p.task, action: p.action, kind: p.kind, model: p.model,
      revision: p.revision ?? null, estimate: p.estimate, started: e.at, ended: null, outcome: null, usage: null, contextAdded: null })
    else if (e.type === 'activation.finished') Object.assign(found.get(p.activation), { ended: e.at, outcome: p.outcome, usage: p.usage })
    // What MYRMIND added, by its own estimate; what the provider imposes is usage.providerContext.
    else if (e.type === 'context.built') found.get(p.activation).contextAdded = p.tokens
  }
  return [...found.values()].map(c => ({ ...c, resource: resources.find(r => r.id === c.model) ?? null,
    source: c.usage ? c.usage.source ?? 'declared' : 'unknown' }))
}

/** The calls that only say how long their prompt was. */
function totalOnly(list) {
  const chars = list.reduce((n, c) => n + c.usage.promptChars, 0)
  const measured = total(list.map(c => c.usage.input))
  return { calls: list.length, chars, estimatedTokens: estimateTokens(chars), measuredInput: measured, remainder: measured.value === null || !list.length ? null : measured.value - estimateTokens(chars),
    note: 'the length of the prompt of one request is exact; a call that asked for files may have sent it more than once, which this length does not say' }
}

/**
 * What the input of the calls is made of, from the compositions the adapter journaled (`usage.composition`).
 * Exact: characters of each block, since they are the text sent. Estimated: tokens, characters / 4. Unavailable: the calls with no composition (a stand-in, an older
 * journal, a client that does not go through the adapter): they are counted apart and never given a composition. The share the client or the provider adds is not
 * decomposed: `remainder` is only what is left of the measured input once the estimate of what MYRMIND sent is taken away, and it carries the error of the estimate.
 * @param {any[]} list model calls
 */
export function compose(list) {
  const composed = list.filter(c => c.usage?.composition)
  const sum = pick => composed.reduce((n, c) => n + pick(c.usage.composition), 0)
  const chars = Object.fromEntries(INPUT_CLASSES.map(k => [k, sum(x => x.chars[k] ?? 0)]))
  const total = sum(x => x.total)
  const measured = total_(composed.map(c => c.usage.input))
  const sentChars = sum(x => x.sentChars)
  const context = composed.filter(c => typeof c.contextAdded === 'number' && c.usage.composition.contextChars > 0)
  return {
    basis: 'characters are exact (the text sent); tokens are characters / 4, an estimate, not a tokenizer',
    calls: list.length, composed: composed.length, unavailable: list.length - composed.length,
    classes: Object.fromEntries(INPUT_CLASSES.map(k => [k, { chars: chars[k], tokens: estimateTokens(chars[k]), share: total ? chars[k] / total : null }])),
    separators: sum(x => x.separators), chars: total, estimatedTokens: estimateTokens(total),
    // Requests the adapter made, not the internal requests of a provider, which are not observable; a request that asked for files carries the prompt again.
    requests: sum(x => x.requests), sentChars, resentChars: sum(x => x.resentChars), estimatedSentTokens: estimateTokens(sentChars),
    measuredInput: measured, providerContext: total_(composed.map(c => c.usage.providerContext)),
    remainder: measured.value === null ? null : measured.value - estimateTokens(sentChars),
    remainderNote: 'measured input minus the estimate of what MYRMIND sent: the client\'s own instructions, tools, session history, provider context and the error of the estimate; not decomposed',
    // Journals from before the blocks were measured only have the length of the prompt: its total is exact, its parts are not available (and are not guessed).
    totalOnly: totalOnly(list.filter(c => !c.usage?.composition && typeof c.usage?.promptChars === 'number')),
    // The context packet counts its own text (`contextAdded`); the blocks that make it up must give the same number, or one of the two is wrong.
    contextAgrees: { compared: context.length, equal: context.filter(c => estimateTokens(c.usage.composition.contextChars) === c.contextAdded).length },
  }
}

/** Money of a call: what the provider said, else the price applied to measured tokens, else unknown. */
export function cost(call) {
  const said = call.usage?.cost
  if (said) return { amount: said.amount, currency: said.currency, source: call.source }
  const price = call.resource?.price
  if (!price || !call.usage) return null
  const used = Object.entries(price).filter(([, rate]) => rate > 0)
  if (used.some(([kind]) => typeof call.usage[kind] !== 'number')) return null
  return { amount: used.reduce((sum, [kind, rate]) => sum + rate * call.usage[kind], 0), currency: call.resource.currency ?? 'unspecified', source: 'estimated' }
}

export function report(events) {
  const all = calls(events)
  const model = all.filter(c => c.model)
  const count = type => events.filter(e => e.type === type).length
  const accepted = count('task.accepted')
  const tokens = byEncoding(model, TOKENS)
  const priced = model.map(c => ({ call: c, cost: cost(c) }))
  const money = Object.fromEntries(Object.entries(groups(priced.filter(x => x.cost), x => x.cost.currency))
    .map(([currency, list]) => [currency, { amount: list.reduce((n, x) => n + x.cost.amount, 0), estimated: list.filter(x => x.cost.source === 'estimated').length }]))
  const unpriced = priced.filter(x => !x.cost).length
  // Waiting: from the moment a task could be taken to the moment it was.
  const readySince = new Map()
  const waits = []
  for (const e of events) {
    const task = e.payload.task
    if (['task.proposed', 'task.ready', 'task.released', 'task.reopened', 'task.refused'].includes(e.type)) readySince.set(task, e.at)
    else if (e.type === 'task.leased' && readySince.has(task)) { waits.push(e.at - readySince.get(task)); readySince.delete(task) }
  }
  const latency = total(model.map(c => c.ended === null ? null : c.ended - c.started))
  const duration = { elapsedMs: events.length ? events.at(-1).at - events[0].at : null, latencyMs: latency,
    executionMs: total(model.map(c => c.usage?.durationMs)), queueMs: total(model.map(c => c.usage?.queueMs)),
    taskWaitingMs: total(waits), toolMs: total(all.filter(c => !c.model).map(c => c.usage?.durationMs)) }
  const local = model.filter(c => c.resource?.access === 'local')
  const hardware = local.length ? each(HARDWARE, local, (c, k) => c.usage?.hardware?.[k]) : null
  const quota = Object.fromEntries(Object.entries(groups(model, c => c.resource?.group ?? c.model))
    .map(([access, list]) => [access, each([...new Set(list.map(c => c.usage?.quota?.unit ?? 'unknown'))], list, (c, unit) => (c.usage?.quota?.unit ?? 'unknown') === unit ? c.usage?.quota?.used : c.usage?.quota ? 0 : undefined)]))
  const categories = Object.fromEntries(Object.entries(groups(all, c => own(CATEGORIES, c.action) ?? 'cognitive'))
    .map(([name, list]) => [name, { calls: list.length, modelCalls: list.filter(c => c.model).length, contextAdded: total(list.filter(c => c.model).map(c => c.contextAdded)),
      tokens: byEncoding(list.filter(c => c.model), ['input', 'output']), latencyMs: total(list.map(c => c.ended === null ? null : c.ended - c.started)) }]))
  // Cost by the categories of ADAPTIVE: what is spent producing, repairing, verifying, coordinating; the context built is counted apart, on the calls that carry it.
  // Deterministic operations (no model) consume resources too: they are counted in their category, with the time they took. Context construction is counted apart
  // (`contextAdded`) and documentary capitalisation is its own category, so a future breakdown can tell them from coordination.
  const weightedBy = list => ({ policy: WEIGHT_POLICY, byEncoding: Object.fromEntries(Object.entries(groups(list.filter(c => c.model), c => c.resource?.encoding ?? c.model)).map(([encoding, same]) => [encoding, total(same.map(c => weightedTokens(c)))])),
    internalTotal: total(list.filter(c => c.model).map(c => weightedTokens(c))), internalTotalNote: 'adds tokens of different tokenizers: an internal budget figure, not a physical measure' })
  const costCategories = Object.fromEntries(Object.entries(groups(all, c => costCategory(c.action, c.revision)))
    .map(([name, list]) => [name, { calls: list.length, modelCalls: list.filter(c => c.model).length, deterministicCalls: list.filter(c => !c.model).length,
      contextAdded: total(list.filter(c => c.model).map(c => c.contextAdded)), tokens: byEncoding(list.filter(c => c.model), TOKENS), weighted: weightedBy(list),
      latencyMs: total(list.map(c => c.ended === null ? null : c.ended - c.started)), deterministicMs: total(list.filter(c => !c.model).map(c => c.usage?.durationMs)) }]))
  // Where the spending went, task by task; what no task owns (coordination of the mission, the engine's own checks of the whole) is under `(mission)`.
  const byTask = Object.fromEntries(Object.entries(groups(all, c => c.task ?? '(mission)')).map(([task, list]) => [task, {
    calls: list.length, revisions: Math.max(1, ...list.map(c => c.revision ?? 1)),
    weighted: weightedBy(list),
    categories: Object.fromEntries(Object.entries(groups(list, c => costCategory(c.action, c.revision))).map(([name, same]) => [name, { calls: same.length, tokens: byEncoding(same.filter(c => c.model), TOKENS), weighted: weightedBy(same) }])) }]))
  // The categories are a partition of the calls: each call is in exactly one. What is known adds up to what is known overall, and a missing measure is missing in both.
  const sumOf = (pick) => { const t = Object.values(costCategories).map(pick); return { known: t.reduce((n, x) => n + (x.known ?? 0), 0), missing: t.reduce((n, x) => n + x.missing, 0) } }
  const close = (a, b) => Math.abs(a - b) < 1e-6
  const whole = weightedBy(model).internalTotal
  const part = sumOf(c => c.weighted.internalTotal)
  // Each token dimension is reconciled on its own, per encoding: input, output, reasoning, cache and provider context are never added to one another.
  const tokenDimensions = Object.fromEntries(TOKENS.map(k => [k, Object.entries(tokens).every(([encoding, t]) => { const sum = sumOf(c => c.tokens[encoding]?.[k] ?? { known: 0, missing: 0 }); return close(sum.known, t[k].known ?? 0) && sum.missing === t[k].missing })]))
  const byTaskWeighted = Object.values(byTask).reduce((n, t) => ({ known: n.known + (t.weighted.internalTotal.known ?? 0), missing: n.missing + t.weighted.internalTotal.missing }), { known: 0, missing: 0 })
  const reconciliation = { calls: Object.values(costCategories).reduce((n, c) => n + c.calls, 0) === all.length && Object.values(byTask).reduce((n, t) => n + t.calls, 0) === all.length,
    weighted: close(part.known, whole.known ?? 0) && part.missing === whole.missing && close(byTaskWeighted.known, whole.known ?? 0) && byTaskWeighted.missing === whole.missing,
    tokens: Object.values(tokenDimensions).every(Boolean), tokenDimensions }
  const inputComposition = { ...compose(model), byCostCategory: Object.fromEntries(Object.entries(groups(model, c => costCategory(c.action, c.revision))).map(([name, list]) => [name, compose(list)])) }
  const value = summarise(events)
  const quality = { accepted, revisions: count('task.refused') + count('task.reopened'), failedCalls: all.filter(c => c.outcome && c.outcome !== 'ok').length,
    refusedDeliveries: count('task.refused'), quarantines: count('task.quarantined'), stalls: count('task.stalled'), corrections: count('task.reopened'),
    refusedCommands: count('command.rejected'), messages: count('message.sent'), claims: count('claim.asserted') }
  return {
    calls: all.length, modelCalls: model.length, sources: Object.fromEntries(Object.entries(groups(model, c => c.source)).map(([s, l]) => [s, l.length])),
    tokens, contextAdded: total(model.map(c => c.contextAdded)), weightedTokens: weightedBy(model), money, unpricedCalls: unpriced, duration, quota, hardware, categories, costCategories, costByTask: byTask, costReconciliation: reconciliation, inputComposition, value, quality,
    // Per accepted task, one indicator per dimension, unknown as soon as something is missing.
    efficiency: {
      tokens: Object.fromEntries(Object.entries(tokens).map(([encoding, t]) => [encoding, { input: per(t.input, accepted), output: per(t.output, accepted) }])),
      money: Object.fromEntries(Object.entries(money).map(([currency, m]) => [currency, unpriced || !accepted ? null : m.amount / accepted])),
      latencyMs: per(latency, accepted), elapsedMs: duration.elapsedMs === null || !accepted ? null : duration.elapsedMs / accepted,
      energyJ: hardware ? per(hardware.energyJ, accepted) : null,
      // Whole-mission AVERAGE cost divided by the number of tasks whose evidence PASSED on a dimension (current revision, still applicable). It is not an attribution of
      // spending to a task. The sets overlap (a task can pass several dimensions): the ratios are not a partition and must not be added. No task: unknown.
      perVerified: Object.fromEntries(['technical', 'review', 'requirements', 'human'].map(dim => { const n = value.dimensions[dim].passed
        return [dim, { tasks: n, weightedTokens: { policy: WEIGHT_POLICY, byEncoding: Object.fromEntries(Object.entries(weightedBy(model).byEncoding).map(([enc, t]) => [enc, per(t, n)])),
            internalTotal: per(weightedBy(model).internalTotal, n) },
          tokens: Object.fromEntries(Object.entries(tokens).map(([encoding, t]) => [encoding, { input: per(t.input, n), output: per(t.output, n) }])),
          money: Object.fromEntries(Object.entries(money).map(([currency, m]) => [currency, unpriced || !n ? null : m.amount / n])),
          latencyMs: per(latency, n), elapsedMs: duration.elapsedMs === null || !n ? null : duration.elapsedMs / n }] })),
    },
  }
}

/** Observed performance of each configuration, from the journal alone: never mixed with what was declared. */
export function observed(events) {
  const out = {}
  for (const [name, list] of Object.entries(groups(calls(events).filter(c => c.model), c => c.model))) {
    const ended = list.filter(c => c.outcome)
    const results = events.filter(e => e.type === 'competency.observed' && e.payload.model === name)
    const latency = total(ended.map(c => c.ended - c.started))
    const used = each(['input', 'output'], ended, (c, k) => c.usage?.[k])
    out[name] = { calls: list.length, inputPerCall: per(used.input, ended.length), outputPerCall: per(used.output, ended.length), failures: ended.filter(c => c.outcome !== 'ok').length, latencyMs: per(latency, ended.length),
      // RAW: every `competency.observed` event, including those the rule of issue #2 excludes (self verdicts, environment failures, twins...). It is NOT the success rate of the
      // admissible observations (`observations.counted = 1`), which is what estimates of competence use: never use this one for adaptive learning.
      rawVerdicts: results.length, rawSuccessRate: results.length ? results.filter(e => e.payload.ok).length / results.length : null }
  }
  return out
}
