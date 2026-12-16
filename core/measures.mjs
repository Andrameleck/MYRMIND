// What a mission really consumed, read from its journal. Raw measures first, each with where it comes from; a measure
// that is not there stays unknown (null) and is counted as missing, never as zero. Tokens of different encodings and
// money of different currencies are never added. Each dimension has its own indicator: there is no single score.
export const SOURCES = ['measured', 'declared', 'estimated', 'simulated']
export const TOKENS = ['input', 'output', 'reasoning', 'cacheRead', 'cacheWrite', 'providerContext']
export const HARDWARE = ['gpuMs', 'peakMemoryMb', 'energyJ']
export const CATEGORIES = { produce: 'cognitive', explore: 'cognitive', repair: 'cognitive', verify: 'validation', integrate: 'validation',
  organize: 'organisational', discuss: 'organisational', reply: 'organisational', consolidate: 'documentary' }

/** A sum that does not pretend: `value` is null as soon as one term is missing, `known` is what was seen. */
export function total(values) {
  const seen = values.filter(v => typeof v === 'number')
  const known = seen.reduce((a, b) => a + b, 0)
  return { value: seen.length === values.length ? known : null, known: seen.length || !values.length ? known : null, missing: values.length - seen.length }
}
const each = (keys, calls, of) => Object.fromEntries(keys.map(k => [k, total(calls.map(c => of(c, k)))]))
const groups = (items, key) => items.reduce((all, x) => ((all[key(x)] ??= []).push(x), all), /** @type {Record<string, any[]>} */ ({}))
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
      estimate: p.estimate, started: e.at, ended: null, outcome: null, usage: null, contextAdded: null })
    else if (e.type === 'activation.finished') Object.assign(found.get(p.activation), { ended: e.at, outcome: p.outcome, usage: p.usage })
    // What MYRMIND added, by its own estimate; what the provider imposes is usage.providerContext.
    else if (e.type === 'context.built') found.get(p.activation).contextAdded = p.tokens
  }
  return [...found.values()].map(c => ({ ...c, resource: resources.find(r => r.id === c.model) ?? null,
    source: c.usage ? c.usage.source ?? 'declared' : 'unknown' }))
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
  const categories = Object.fromEntries(Object.entries(groups(all, c => CATEGORIES[c.action] ?? 'cognitive'))
    .map(([name, list]) => [name, { calls: list.length, modelCalls: list.filter(c => c.model).length, contextAdded: total(list.filter(c => c.model).map(c => c.contextAdded)),
      tokens: byEncoding(list.filter(c => c.model), ['input', 'output']), latencyMs: total(list.map(c => c.ended === null ? null : c.ended - c.started)) }]))
  const quality = { accepted, revisions: count('task.refused') + count('task.reopened'), failedCalls: all.filter(c => c.outcome && c.outcome !== 'ok').length,
    refusedDeliveries: count('task.refused'), quarantines: count('task.quarantined'), stalls: count('task.stalled'), corrections: count('task.reopened'),
    refusedCommands: count('command.rejected'), messages: count('message.sent'), claims: count('claim.asserted') }
  return {
    calls: all.length, modelCalls: model.length, sources: Object.fromEntries(Object.entries(groups(model, c => c.source)).map(([s, l]) => [s, l.length])),
    tokens, contextAdded: total(model.map(c => c.contextAdded)), money, unpricedCalls: unpriced, duration, quota, hardware, categories, quality,
    // Per accepted task, one indicator per dimension, unknown as soon as something is missing.
    efficiency: {
      tokens: Object.fromEntries(Object.entries(tokens).map(([encoding, t]) => [encoding, { input: per(t.input, accepted), output: per(t.output, accepted) }])),
      money: Object.fromEntries(Object.entries(money).map(([currency, m]) => [currency, unpriced || !accepted ? null : m.amount / accepted])),
      latencyMs: per(latency, accepted), elapsedMs: duration.elapsedMs === null || !accepted ? null : duration.elapsedMs / accepted,
      energyJ: hardware ? per(hardware.energyJ, accepted) : null,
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
      verdicts: results.length, success: results.length ? results.filter(e => e.payload.ok).length / results.length : null }
  }
  return out
}
