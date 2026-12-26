// What a mission really consumed, read from its journal. Raw measures first, each with where it comes from; a measure
// that is not there stays unknown (null) and is counted as missing, never as zero. Tokens of different encodings and
// money of different currencies are never added. Each dimension has its own indicator: there is no single score.
import { summarise } from './value.mjs'
import { WEIGHTS, weigh } from './resources.mjs'
import { INPUT_CLASSES, estimateTokens } from './composition.mjs'
import { efficiencyDecisions } from './events.mjs'
import { RULE, admissibility, originOfChecks, proofOf } from './observations.mjs'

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

const encodingOf = c => c.resource?.encoding ?? c.model
/** An input declared by the provider is only complete when every attempt of the call declared its own: a sum of some of them is partial, and stays unknown as a whole. */
const complete = c => typeof c.usage?.input === 'number' && (!c.usage.composition || (c.usage.composition.requests > 0 && c.usage.composition.declared === c.usage.composition.requests))

/**
 * The input declared by the providers, one figure per encoding: tokens of different tokenizers are not added. `value` is null as soon as one call of the encoding
 * did not declare its input, or declared it for only some of its attempts (`partial`); `known` is what was declared.
 */
function declared(list) {
  return Object.fromEntries(Object.entries(groups(list, encodingOf)).map(([encoding, same]) => {
    const seen = same.filter(c => typeof c.usage?.input === 'number')
    const sum = total(same.map(c => complete(c) ? c.usage.input : null))
    return [encoding, { calls: same.length, value: sum.value, known: seen.reduce((n, c) => n + c.usage.input, 0), missing: same.length - seen.length, partial: seen.filter(c => !complete(c)).length }]
  }))
}

/** The calls that only say how long their prompt was (journals from before the blocks were measured): the length of the FINAL prompt, not what was sent in all. */
function totalOnly(list) {
  const input = declared(list)
  const byEncoding = Object.fromEntries(Object.entries(groups(list, encodingOf)).map(([encoding, same]) => {
    const chars = same.reduce((n, c) => n + c.usage.promptChars, 0)
    const measured = input[encoding]
    // Valid only if each call made ONE request: with several, what was sent in all is more than this length, and an old journal does not say how many there were.
    return [encoding, { calls: same.length, chars, estimatedTokens: estimateTokens(chars), measuredInput: measured, providerContext: total(same.map(c => c.usage.providerContext)),
      remainderIfOneRequestEach: measured.value === null ? null : measured.value - estimateTokens(chars) }]
  }))
  return { calls: list.length, chars: list.reduce((n, c) => n + c.usage.promptChars, 0), byEncoding,
    note: 'the length of the final prompt is exact; the volume sent in all is not known (a call may have made several requests); equal lengths do not mean equal texts' }
}

/**
 * The deterministic operations the engine ran (`operation.result`), apart from the calls to models: they have no tokens, and their time is inside the activation that ran them,
 * so it is told here and never added to the latency of the calls. A journal from before them has none: `recorded` is then 0, which is not "no operation was run".
 * @param {any[]} events
 */
export function operationsOf(events) {
  const ops = events.filter(e => e.type === 'operation.result').map(e => e.payload)
  const count = (items, key) => items.reduce((all, x) => { const k = String(key(x)); all[k] = (all[k] ?? 0) + 1; return all }, /** @type {Record<string, number>} */ (Object.create(null)))
  const failed = ops.filter(o => o.result?.pass === false)
  return {
    recorded: ops.length, byOutcome: count(ops, o => o.outcome), byScope: count(ops, o => o.scope), byOperation: count(ops, o => o.operation), bySource: count(ops, o => o.source ?? 'unknown'),
    // A refusal or an operation that could not be run has no result: it is neither a pass nor a failure of the product.
    findings: { passed: ops.filter(o => o.result?.pass === true).length, admissible: ops.filter(o => o.result?.admissible === true).length,
      note: 'passed is the raw count of checks that ended well, trivial ones included: it is not a proof and is never what is learned from; admissible is', failed: failed.length, none: ops.filter(o => !o.result).length },
    // Where the failures come from: established or not, product or environment; what is not established stays unknown.
    causes: { product: failed.filter(o => o.cause?.origin === 'product').length, environment: failed.filter(o => o.cause?.origin === 'environment').length, unknown: failed.filter(o => !o.cause || o.cause.origin === 'unknown').length,
      established: failed.filter(o => o.cause?.established).length, notEstablished: failed.filter(o => !o.cause?.established).length },
    refused: ops.filter(o => o.outcome === 'refused').length, unavailable: ops.filter(o => o.outcome === 'unavailable').length,
    durationMs: { embedded: total(ops.filter(o => o.scope === 'embedded').map(o => o.resources?.durationMs ?? null)), standalone: total(ops.filter(o => o.scope === 'standalone').map(o => o.resources?.durationMs ?? null)),
      note: 'inside the time of the activation that ran each operation: not added to the latency of the calls' },
    activations: new Set(ops.map(o => o.activation)).size,
  }
}

/**
 * The order of the blocks of the prompts (issue #28), from what each call journaled about itself (`usage.order`). Three things, never merged:
 * the VOLUME sent (characters of the head of the prompt: the same in every order, nothing is removed), the COMMON PREFIX with the previous call on the same task
 * (exact characters; what the order gives, or would have given, in the historical and in the stable order; a condition for a cache, not a cache), and the CACHE the provider
 * declared reading (tokens, per encoding, never added across tokenizers). No economy is stated: it would be read on the weighted tokens of a comparison, not here.
 * @param {any[]} list model calls
 */
export function contextOrder(list) {
  const ordered = list.filter(c => c.usage?.order)
  const next = ordered.filter(c => c.usage.order.prefix)
  const sum = (items, pick) => items.reduce((n, c) => n + pick(c.usage.order), 0)
  return {
    calls: ordered.length, withoutMeasure: list.length - ordered.length, byMode: Object.fromEntries(Object.entries(groups(ordered, c => c.usage.order.mode)).map(([m, same]) => [m, same.length])),
    volume: { headChars: sum(ordered, o => o.chars), note: 'the same text in every order: this does not change' },
    prefix: { comparedCalls: next.length, historicalChars: sum(next, o => o.prefix.historical), stableChars: sum(next, o => o.prefix.stable),
      note: 'characters two successive calls on the same task have in common from the start; exact; a condition for the provider to reuse what it read, not a reuse' },
    cache: Object.fromEntries(Object.entries(groups(ordered, encodingOf)).map(([encoding, same]) => [encoding, { cacheReadTokens: total(same.map(c => c.usage?.cacheRead)), inputTokens: total(same.map(c => c.usage?.input)) }])),
    economy: { claimed: false, note: 'no economy is stated here: the cache is the provider\'s, and an economy is read on the weighted tokens of a comparison between off and on (same missions, same seeds), with quality and retries alongside' },
  }
}

/**
 * What the selection of the code by the information need of the action did, or would have done (`usage.selection`, issue #29): the decisions and their reasons, the characters
 * withheld (in `observe`, what `on` would have withheld: an upper bound), how often the model then asked to read (only `on` can tell: `observe` sends everything), and what the
 * reading turns cost, in characters and, when the provider declared them, in weighted tokens (the turns after the first request of the call). No economy is stated: it is read
 * on the weighted tokens of a comparison between off and on, with the reading turns counted.
 * @param {any[]} list model calls
 */
export function contextSelection(list) {
  const chosen = list.filter(c => c.usage?.selection)
  const sel = c => c.usage.selection
  const applied = chosen.filter(c => sel(c).applied)
  const read = applied.filter(c => sel(c).readAsked)
  // The cost of a set of rounds, whole: the characters of their prompts and, when every round declared its tokens, the weighted tokens (otherwise null: never guessed).
  const cost = rounds => {
    const w = rounds.map(r => (r.input === null && r.output === null ? null : weightedTokens({ usage: { input: r.input ?? 0, output: r.output ?? 0, cacheRead: r.cacheRead ?? 0 } })))
    return { count: rounds.length, chars: rounds.reduce((n, r) => n + r.chars, 0), weightedTokens: w.some(x => x === null) ? null : w.reduce((n, x) => (n ?? 0) + (x ?? 0), 0) }
  }
  const count = items => Object.fromEntries(Object.entries(groups(items, c => `${sel(c).action}:${sel(c).decision}:${sel(c).reason}`)).map(([k, same]) => [k, same.length]))
  return {
    calls: chosen.length, withoutMeasure: list.length - chosen.length, byMode: Object.fromEntries(Object.entries(groups(chosen, c => sel(c).mode)).map(([m, same]) => [m, same.length])),
    threshold: { minChars: [...new Set(chosen.map(c => sel(c).minChars ?? null))], note: 'the code is withheld only from this many characters; a chosen first value, not a measured optimum (docs/connaissance/contexte-selon-l-action.md)' },
    decisions: count(chosen),
    observed: { wouldWithholdCalls: chosen.filter(c => sel(c).mode === 'observe' && sel(c).decision === 'reduce').length, withheldCharsUpperBound: chosen.filter(c => sel(c).mode === 'observe').reduce((n, c) => n + sel(c).withheldChars, 0),
      note: 'what `on` would have withheld, if the model never asked to read; observe sends everything, so the reading rate is not observable there' },
    // The whole cost of reading, round by round, for the calls that read: the turn that ASKS (it exists only because the code was withheld: a prompt without the code, and the answer that
    // asks) and the turn that CARRIES the code again (the whole prompt, the code and the answer). `allRoundsOfAppliedCalls` is the figure to set against the same calls in `off`.
    applied: { calls: applied.length, withheldChars: applied.reduce((n, c) => n + sel(c).withheldChars, 0), readCalls: read.length, readRate: applied.length ? read.length / applied.length : null,
      readCost: { askTurns: cost(read.map(c => sel(c).rounds[0]).filter(Boolean)), carryingTurns: cost(read.flatMap(c => sel(c).rounds.slice(1))), allRoundsOfReadCalls: cost(read.flatMap(c => sel(c).rounds)),
        note: 'null: a provider did not declare its tokens' },
      allRoundsOfAppliedCalls: cost(applied.flatMap(c => sel(c).rounds)) },
    economy: { claimed: false, note: 'no economy is stated here: the characters not sent are paid back by the reading turns (a call carries about 10 000 tokens before its prompt); read the weighted tokens of a comparison between off and on over the same missions, with the reading rate and the quality alongside' },
  }
}

/**
 * What the differential transmission did, or would have done (`usage.differential`, issue #30), the notions kept apart: the characters of identical files (same content as an earlier
 * transmission of the same task), those avoidable IN THEORY (observe: whatever the backend, net of the reference line), those APPLICABLE (a conversation confirmed to be kept: only
 * these can be replaced), and those EFFECTIVELY AVOIDED (on, net of the references, and zero when the call went back to the full text). The calls sent again in full, the files of
 * a reference the model asked to read, and the whole cost of the rounds, tokens only when declared. No economy is claimed.
 * @param {any[]} list model calls
 */
export function contextDifferential(list) {
  const seen = list.filter(c => c.usage?.differential)
  const d = c => c.usage.differential
  const sum = pick => seen.reduce((n, c) => n + pick(d(c)), 0)
  const reasons = {}
  for (const c of seen) for (const r of d(c).reasons ?? []) reasons[r] = (reasons[r] ?? 0) + 1
  const rounds = seen.flatMap(c => d(c).rounds ?? [])
  const w = rounds.map(r => (r.input === null && r.output === null ? null : weightedTokens({ usage: { input: r.input ?? 0, output: r.output ?? 0, cacheRead: r.cacheRead ?? 0 } })))
  return {
    calls: seen.length, withoutMeasure: list.length - seen.length, byMode: Object.fromEntries(Object.entries(groups(seen, c => d(c).mode)).map(([m, same]) => [m, same.length])),
    chars: { identical: sum(x => x.chars.identical), theoreticalAvoidable: sum(x => x.chars.theoreticalAvoidable), applicableAvoidable: sum(x => x.chars.applicableAvoidable), effectivelyAvoided: sum(x => x.chars.avoided) },
    calls_: { applied: seen.filter(c => d(c).applied).length, fullRetries: seen.filter(c => d(c).fullRetry).length, referencedFilesRead: sum(x => x.readReferenced),
      confirmed: seen.filter(c => d(c).continuity?.confirmation === 'confirmed').length, notConfirmed: seen.filter(c => d(c).continuity?.confirmation === 'not-confirmed').length },
    reasons,
    cost: { rounds: rounds.length, chars: rounds.reduce((n, r) => n + r.chars, 0), weightedTokens: w.length === 0 || w.some(x => x === null) ? null : w.reduce((n, x) => (n ?? 0) + (x ?? 0), 0), note: 'null: a provider did not declare its tokens' },
    economy: { claimed: false, note: 'the theoretical figure is a ceiling, not a saving: only the weighted tokens of a comparison between off and on, with the retries and the reading turns counted, can state one' },
  }
}

/**
 * What the input of the calls is made of, from the compositions the adapter journaled (`usage.composition`).
 * Exact: the characters of each block, since they are the text sent. Estimated: tokens, characters / 4. Declared: the input the provider says it measured, one figure per
 * encoding (never added across tokenizers). Unavailable: the calls with no composition, counted apart and never given one.
 * `remainder` is a gap between a declared measure and an estimate: it is not a measure of what the client or the provider imposes, and it is not decomposed.
 * @param {any[]} list model calls
 */
export function compose(list) {
  const composed = list.filter(c => c.usage?.composition)
  const sum = (items, pick) => items.reduce((n, c) => n + pick(c.usage.composition), 0)
  const chars = Object.fromEntries(INPUT_CLASSES.map(k => [k, sum(composed, x => x.chars[k] ?? 0)]))
  const grand = sum(composed, x => x.total)
  const sentChars = sum(composed, x => x.sentChars)
  const context = composed.filter(c => typeof c.contextAdded === 'number' && c.usage.composition.contextChars > 0)
  const input = declared(composed)
  const byEncoding = Object.fromEntries(Object.entries(groups(composed, encodingOf)).map(([encoding, same]) => {
    const sent = sum(same, x => x.sentChars)
    const measured = input[encoding]
    return [encoding, { calls: same.length, chars: sum(same, x => x.total), sentChars: sent, estimatedSentTokens: estimateTokens(sent), measuredInput: measured,
      providerContext: total(same.map(c => c.usage.providerContext)), remainder: measured.value === null ? null : measured.value - estimateTokens(sent) }]
  }))
  return {
    basis: 'characters are exact (the text sent); tokens are characters / 4, an estimate, not a tokenizer; declared input is one figure per encoding',
    calls: list.length, composed: composed.length, unavailable: list.length - composed.length,
    // The prompt as it ended: its blocks and separators ARE the prompt, counted once.
    classes: Object.fromEntries(INPUT_CLASSES.map(k => [k, { chars: chars[k], tokens: estimateTokens(chars[k]), share: grand ? chars[k] / grand : null }])),
    separators: sum(composed, x => x.separators), chars: grand, estimatedTokens: estimateTokens(grand),
    // Everything the client was asked: the attempts of the adapter (not the internal requests of a provider, which are not observable). An attempt that failed is an attempt,
    // not a confirmed reception. What was sent again is told by class, so that one can see what the repetition is made of.
    requests: { attempts: sum(composed, x => x.requests), answered: sum(composed, x => x.answered), unconfirmed: sum(composed, x => x.requests - x.answered), declaredInput: sum(composed, x => x.declared) },
    sent: { chars: sentChars, estimatedTokens: estimateTokens(sentChars), unconfirmedChars: sum(composed, x => x.unconfirmedChars), separators: sum(composed, x => x.sentSeparators),
      byClass: Object.fromEntries(INPUT_CLASSES.map(k => [k, { sent: sum(composed, x => x.sentByClass[k] ?? 0), resent: sum(composed, x => x.resentByClass[k] ?? 0) }])),
      resent: { chars: sum(composed, x => x.resentChars), separators: sum(composed, x => x.resentSeparators) } },
    // Per encoding, because tokens of different tokenizers are not the same unit.
    byEncoding,
    // The context packet counts its own text (`contextAdded`); the blocks that make it up must give the same number, or one of the two is wrong.
    contextAgrees: { compared: context.length, equal: context.filter(c => estimateTokens(c.usage.composition.contextChars) === c.contextAdded).length },
    // Journals from before the blocks were measured only have the length of the prompt.
    totalOnly: totalOnly(list.filter(c => !c.usage?.composition && typeof c.usage?.promptChars === 'number')),
    remainderNote: 'a gap between the input a provider declares and the estimate of what MYRMIND sent: it is not a measure of the context imposed by the client or the provider, and it carries the error of the estimate',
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
  const decisions = efficiencyDecisions(events)
  const tally = (items, key) => items.reduce((all, x) => { const k = String(key(x)); all[k] = (all[k] ?? 0) + 1; return all }, /** @type {Record<string, number>} */ (Object.create(null)))
  const decisionReport = { count: decisions.length, recorded: decisions.filter(d => !d.derived).length, derived: decisions.filter(d => d.derived).length, byOrganisation: tally(decisions, d => d.organisation), byKind: tally(decisions, d => d.decision),
    note: 'derived: read back from the events of the mechanisms in a journal from before efficiency.decision' }
  const value = summarise(events)
  const quality = { accepted, revisions: count('task.refused') + count('task.reopened'), failedCalls: all.filter(c => c.outcome && c.outcome !== 'ok').length,
    refusedDeliveries: count('task.refused'), quarantines: count('task.quarantined'), stalls: count('task.stalled'), corrections: count('task.reopened'),
    refusedCommands: count('command.rejected'), messages: count('message.sent'), claims: count('claim.asserted') }
  return {
    calls: all.length, modelCalls: model.length, sources: Object.fromEntries(Object.entries(groups(model, c => c.source)).map(([s, l]) => [s, l.length])),
    contextOrder: contextOrder(model),
    contextSelection: contextSelection(model),
    contextDifferential: contextDifferential(model),
    tokens, contextAdded: total(model.map(c => c.contextAdded)), weightedTokens: weightedBy(model), money, unpricedCalls: unpriced, duration, quota, hardware, categories, costCategories, costByTask: byTask, costReconciliation: reconciliation, inputComposition, operations: operationsOf(events), decisions: decisionReport, value, quality,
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

/**
 * What the rule of `core/observations.mjs` says of every `competency.observed` event, replayed from the journal alone (the same rule, in the same order, as the projection
 * that fills `observations.counted`): `seq` of the event -> whether it is admissible. The origin of a refusal that an older event did not record is read from the failed
 * checks seen BEFORE it, as the migration does; a result of a revision already counted for the same agent and task is a twin and does not count.
 * @param {any[]} events @returns {Map<any, boolean>}
 */
export function admissibleVerdicts(events) {
  const verdict = new Map()
  const counted = new Set()
  const checks = []
  for (const e of events) {
    if (e.type === 'check.recorded') { checks.push(e); continue }
    if (e.type !== 'competency.observed') continue
    const p = e.payload
    const proof = p.proof ?? proofOf(p.method)
    let origin, certainty
    if (p.origin !== undefined) ({ origin, certainty = null } = p)
    else if (p.ok || p.method === 'self') ({ origin, certainty } = { origin: null, certainty: null })
    else if (p.method !== 'test') ({ origin, certainty } = { origin: 'unknown', certainty: 'uncertain' })
    else {
      const failed = checks.filter(c => c.mission === e.mission && c.payload.task === p.task && c.payload.revision === p.revision && !c.payload.pass && !c.payload.trivial).map(c => c.payload)
      ;({ origin, certainty } = failed.length ? originOfChecks(failed) : { origin: 'unknown', certainty: 'uncertain' })
    }
    const key = `${e.mission}\u0000${p.agent}\u0000${p.task}\u0000${p.revision}`
    const ok = admissibility({ ok: !!p.ok, proof, origin, certainty }, { twin: counted.has(key) }).counted
    if (ok) counted.add(key)
    verdict.set(e, ok)
  }
  return verdict
}

/** Observed performance of each configuration, from the journal alone: never mixed with what was declared. */
export function observed(events) {
  const out = {}
  const verdicts = admissibleVerdicts(events)
  for (const [name, list] of Object.entries(groups(calls(events).filter(c => c.model), c => c.model))) {
    const ended = list.filter(c => c.outcome)
    const results = events.filter(e => e.type === 'competency.observed' && e.payload.model === name)
    const latency = total(ended.map(c => c.ended - c.started))
    const used = each(['input', 'output'], ended, (c, k) => c.usage?.[k])
    out[name] = { calls: list.length, inputPerCall: per(used.input, ended.length), outputPerCall: per(used.output, ended.length), failures: ended.filter(c => c.outcome !== 'ok').length, latencyMs: per(latency, ended.length),
      // RAW: every `competency.observed` event, including those the rule of issue #2 excludes (self verdicts, environment failures, twins...). It is NOT the success rate of the
      // admissible observations (`observations.counted = 1`), which is what estimates of competence use: never use this one for adaptive learning.
      rawVerdicts: results.length, rawSuccessRate: results.length ? results.filter(e => e.payload.ok).length / results.length : null,
      // ADMISSIBLE: only the observations the rule counts, with the version of that rule: the rate that estimates of competence are built on (issue #16). Null when none counts.
      admissibleVerdicts: results.filter(e => verdicts.get(e)).length,
      admissibleSuccessRate: results.some(e => verdicts.get(e)) ? results.filter(e => verdicts.get(e) && e.payload.ok).length / results.filter(e => verdicts.get(e)).length : null,
      rule: RULE }
  }
  return out
}
