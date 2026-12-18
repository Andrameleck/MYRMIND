// Contract of the Cognitive Router (CORE p.6-10): what an action requires, what a resource offers, and why a
// resource is refused. The advanced choice (scores, learning) comes after the real adapters; the baseline below
// takes the first admissible resource in the order declared.
import { missingOperations } from './operations.mjs'
import { need, text, list, number, int, id } from './validate.mjs'
import { notEnforced } from './permissions.mjs'

export const KINDS = ['deterministic', 'procedural', 'instrumental', 'cognitive', 'hybrid', 'human']
export const ACCESS = ['local', 'free_api', 'paid_api', 'subscription', 'private']
const LEVELS = ['low', 'normal', 'high']

/**
 * @typedef {{competencies: Record<string, number>, strictCompetencies?: string[], validation?: string[], tradeoff?: any, need: 'explore'|'build', kind: string, operations?: string[], mandatory?: boolean, scope?: 'task'|'mission', capabilities: string[], minContext: number, criticality: string, verifiability: 'test'|'review'|'none',
 *            reversible: boolean, uncertainty: number, rights: string[], ceilingTokens: number|null}} ActionRequirements
 * @typedef {{id: string, model: string, version: string|null, provider: string, access: string, adapter: string,
 *            capabilities: string[], contextWindow: number, maxParallel: number, confinement?: import('./permissions.mjs').Capabilities}} Resource
 * @typedef {{noDataLeaves?: boolean, hardware?: {memoryMb?: number}, localOnly?: boolean, noPaid?: boolean, providers?: string[]}} Constraints  strict: no fallback relaxes them
 * @typedef {{resource: string|null, kind: string, rejected: {resource: string, why: string}[], reason: string}} Routing
 */

/** Domain, difficulty, dependencies and write sets stay on the task itself. @returns {ActionRequirements} */
export function requirements(r) {
  const kind = r.kind ?? 'cognitive'
  need(KINDS.includes(kind), `requirements: unknown kind: ${kind}`)
  need(LEVELS.includes(r.criticality ?? 'normal'), 'requirements: criticality is low, normal or high')
  need(['test', 'review', 'none'].includes(r.verifiability ?? 'review'), 'requirements: unknown verifiability')
  need(['task', 'mission'].includes(r.scope ?? 'task'), 'requirements: scope is task or mission')
  need(r.mandatory === undefined || typeof r.mandatory === 'boolean', 'requirements: mandatory is true or false')
  const uncertainty = number(r.uncertainty ?? 0.5, 'uncertainty', 0)
  need(uncertainty <= 1, 'uncertainty: at most 1')
  need(['explore', 'build'].includes(r.need ?? 'build'), 'requirements: need is explore or build')
  const competencies = r.competencies ?? {}
  for (const [domain, level] of Object.entries(competencies)) need(number(level, `competencies.${domain}`, 0) <= 1, `competencies.${domain}: at most 1`)
  const strict = list(r.strictCompetencies, 'strictCompetencies')
  const validation = list(r.validation, 'validation')
  for (const method of validation) need(['test', 'self', 'independent_review', 'user'].includes(method), `validation: unknown method: ${method}`)
  if (r.tradeoff !== undefined) {
    text(r.tradeoff?.question, 'tradeoff.question')
    need(Object.keys(r.tradeoff.options ?? {}).length >= 2, 'tradeoff: at least two options')
  }
  return {
    competencies, ...(strict.length ? { strictCompetencies: strict } : {}), ...(validation.length ? { validation } : {}), ...(r.tradeoff === undefined ? {} : { tradeoff: r.tradeoff }),
    need: r.need ?? 'build', kind, capabilities: list(r.capabilities, 'capabilities'), operations: list(r.operations, 'operations'), rights: list(r.rights, 'rights'),
    // `mandatory`: when its check ran and failed, the mission can not end in success. `scope: 'mission'`: the check covers the whole project, not one task.
    mandatory: r.mandatory === true, scope: r.scope ?? 'task',
    minContext: int(r.minContext ?? 0, 'minContext', 0), criticality: r.criticality ?? 'normal', verifiability: r.verifiability ?? 'review',
    reversible: r.reversible !== false, uncertainty, ceilingTokens: r.ceilingTokens === undefined || r.ceilingTokens === null ? null : int(r.ceilingTokens, 'ceilingTokens', 1),
  }
}

/** Throws unless the description of a resource makes sense. It never holds a credential. */
export function resource(r) {
  id(r?.id, 'resource')
  for (const key of ['model', 'provider', 'adapter']) text(r[key], `resource.${key}`)
  need(ACCESS.includes(r.access), `resource: unknown access: ${r.access}`)
  list(r.capabilities, 'resource.capabilities')
  if (r.operations !== undefined) list(r.operations, 'resource.operations')
  int(r.contextWindow, 'resource.contextWindow', 1)
  int(r.maxParallel, 'resource.maxParallel', 1)
  for (const key of ['quality', 'quotaUsed']) if (r[key] !== undefined) need(number(r[key], `resource.${key}`, 0) <= 1, `resource.${key}: at most 1`)
  if (r.latencyMs !== undefined) number(r.latencyMs, 'resource.latencyMs', 0)
  for (const v of Object.values(r.price ?? {})) number(v, 'resource.price', 0)
  need(!Object.keys(r).some(k => /key|token|secret|password|credential/i.test(k)), 'resource: no credentials in a description')
}

/** Why this resource may not do this action, or null. @param {Partial<ActionRequirements>} needs @param {Resource} r @param {Constraints} [constraints] */
export function eligibility(needs, r, constraints = {}) {
  if (constraints.localOnly && r.access !== 'local') return 'local only'
  if (constraints.noPaid && r.access === 'paid_api') return 'no paid access'
  // What an access does with data is unknown until it says so: unknown counts as leaving.
  if (constraints.noDataLeaves && /** @type {any} */ (r).dataLeaves !== false) return 'data would leave the machine'
  const memory = /** @type {any} */ (r).hardware?.memoryMb
  if (constraints.hardware?.memoryMb !== undefined && memory > constraints.hardware.memoryMb) return 'not enough memory on this machine'
  if (constraints.providers && !constraints.providers.includes(r.provider)) return 'provider not allowed'
  const missing = (needs.capabilities ?? []).filter(c => !r.capabilities.includes(c))
  if (missing.length) return `missing capability: ${missing.join(', ')}`
  // What MYRMIND itself performs for the agent is asked apart from what the client's own tools do (core/operations.mjs).
  const lacking = missingOperations(/** @type {any} */ (needs).operations ?? [], /** @type {any} */ (r))
  if (lacking.length) return `missing operation: ${lacking.join(', ')} (not offered in the ${/** @type {any} */ (r).modality ?? 'managed'} modality)`
  if ((needs.minContext ?? 0) > r.contextWindow) return 'context too small'
  if (needs.rights?.length) {
    if (!r.confinement) return 'confinement unknown'
    const weak = notEnforced(needs.rights, r.confinement)
    if (weak.length) return `not enforced: ${weak.join(', ')}`
  }
  return null
}

/** Baseline: no model when none is needed, else the first admissible resource. @returns {Routing} */
export function route(needs, resources, constraints) {
  if (!['cognitive', 'hybrid'].includes(needs.kind ?? 'cognitive')) return { resource: null, kind: needs.kind, rejected: [], reason: 'no model needed' }
  const rejected = []
  for (const r of resources) {
    const why = eligibility(needs, r, constraints)
    if (!why) return { resource: r.id, kind: needs.kind ?? 'cognitive', rejected, reason: 'first admissible resource' }
    rejected.push({ resource: r.id, why })
  }
  return { resource: null, kind: needs.kind ?? 'cognitive', rejected, reason: 'no admissible resource' }
}
