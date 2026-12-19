// Interchangeable routing policies (CORE p.7-9). Eligibility always comes first; a policy only ranks what is allowed.
// Every decision is returned with its candidates, terms and refusals, to be journalled. No provider is known here.
import { eligibility } from './router.mjs'

export const ROUTING = ['fixed', 'first', 'multi', 'adaptive']
export const PLANNED = ['mission'] // optimisation over a whole mission: not written
export const WEIGHTS = { cost: 0.3, latency: 0.1, risk: 0.5, switch: 0.1, quota: 0.3 }
const PRIOR = 4

/** What the action asks for, from what the engine knows. */
export function describe(db, state, task, estimate) {
  const dependents = task ? state.tasks.filter(t => t.deps.includes(task.id)).length : 0
  const known = task ? Number(db.prepare('SELECT COUNT(*) AS n FROM observations WHERE domain = ?').get(task.domain)?.n) : 0
  return { volume: estimate ?? 0, difficulty: task?.difficulty ?? 1, critical: !!task?.critical, verifiability: task?.requirements?.verifiability ?? 'review',
    reversible: task?.requirements?.reversible !== false, dependents, novel: !known, uncertainty: task?.requirements?.uncertainty ?? 0.5, domain: task?.domain ?? 'general' }
}

/** How much an error would cost, about 0.5 (routine) to 2 (critical, much depends on it). */
export const stakes = d => Math.min(2, 0.5 + (d.critical ? 0.5 : 0) + Math.min(0.5, d.dependents * 0.25) + Math.max(0, d.difficulty - 1) * 0.25 + (d.reversible ? 0 : 0.5))

function quality(db, resource, domain, learn) {
  const prior = resource.quality ?? 0.5
  if (!learn) return prior
  const row = db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(ok), 0) AS s FROM observations WHERE model = ? AND domain = ? AND counted = 1').get(resource.id, domain)
  return (PRIOR * prior + Number(row?.s)) / (PRIOR + Number(row?.n))
}

/**
 * @returns {{policy: string, resource: string|null, descriptor: any, candidates: any[], rejected: {resource: string, why: string}[], reason: string}}
 */
export function decide(db, state, { task: name, agent, estimate = 0, busy = {} }) {
  const task = name ? state.task(name) : null
  const settings = state.params.routing ?? {}
  const policy = settings.policy ?? 'first'
  const descriptor = describe(db, state, task, estimate)
  const rejected = []
  const open = []
  for (const r of state.params.resources) {
    const why = eligibility(task?.requirements ?? {}, r, state.params.constraints)
      ?? (estimate > r.contextWindow ? 'context too small for this call' : null)
      ?? (r.quotaUsed >= 1 ? 'quota exhausted' : null)
      ?? (r.maxParallel && (busy[r.group ?? r.id] ?? 0) >= r.maxParallel ? 'resource full' : null)
    if (why) rejected.push({ resource: r.id, why })
    else open.push(r)
  }
  // A mandate may ask for another resource than the one that failed, when there is another.
  const avoid = policy === 'fixed' ? [] : state.agent(agent)?.profile?.mandate?.avoid ?? []
  if (open.some(r => !avoid.includes(r.id))) for (const r of [...open]) if (avoid.includes(r.id)) { open.splice(open.indexOf(r), 1); rejected.push({ resource: r.id, why: 'avoided by the mandate' }) }
  const result = (resource, candidates, reason) => ({ policy, resource, descriptor, candidates, rejected, reason })
  if (policy === 'fixed') {
    // No silent fallback: an experiment that fixes the model must not get another.
    const chosen = open.find(r => r.id === settings.fixed)
    return result(chosen?.id ?? null, [], chosen ? 'fixed' : 'the fixed resource is not admissible')
  }
  if (policy === 'first' || !open.length) return result(open[0]?.id ?? null, [], open.length ? 'first admissible' : 'no admissible resource')

  const weights = { ...WEIGHTS, ...settings.weights }
  const price = r => r.price ? estimate * (r.price.input ?? 0) + estimate * 0.2 * (r.price.output ?? 0) : null
  const highest = values => Math.max(0, ...values.filter(v => v !== null && v !== undefined))
  const dearest = Number(highest(open.map(price)))
  // Amounts in different currencies do not compare: then only what is free is cheaper than the rest.
  const mixed = new Set(open.filter(r => Number(price(r)) > 0).map(r => r.currency ?? '')).size > 1
  const slowest = highest(open.map(r => r.latencyMs))
  const last = db.prepare("SELECT resource FROM sessions WHERE mission = ? AND agent = ? AND state = 'open' ORDER BY seq DESC LIMIT 1").get(state.mission, agent ?? '')
  const candidates = open.map(r => {
    const q = quality(db, r, descriptor.domain, policy === 'adaptive')
    // Unknown is never free: an unknown price or latency counts as the worst, an unknown quota as half used.
    const terms = { quality: q, cost: price(r) === null || (mixed && Number(price(r)) > 0) ? 1 : dearest ? Number(price(r)) / dearest : 0,
      latency: r.latencyMs === undefined ? 1 : slowest ? r.latencyMs / slowest : 0,
      risk: (1 - q) * stakes(descriptor), switch: last && last.resource !== r.id ? 1 : 0, quota: r.quotaUsed ?? 0.5 }
    const utility = q - Object.entries(weights).reduce((sum, [key, w]) => sum + w * terms[key], 0)
    return { resource: r.id, utility: Math.round(utility * 10000) / 10000, terms }
  }).sort((a, b) => b.utility - a.utility || (a.resource < b.resource ? -1 : 1))
  return result(candidates[0].resource, candidates, 'highest utility')
}

export const routingCommands = {
  // Format 2 adds the organisation that decided and the policy by name; what the mechanism does not state is said, not invented.
  'routing.record': ({ state, payload }) => [{ type: 'routing.decided', version: 1, payload: { format: 2, organisation: state.mode, policyId: payload.policy ?? null, ...payload,
    unavailable: { policyVersion: 'the routing policy has no version of its own' } } }],
}
