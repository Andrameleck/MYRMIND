// The universal registry of cognitive resources. Three things are kept apart:
//   models   what a model is able to do, whoever serves it;
//   accesses one way of reaching a model, with its own costs, quota, limits and guarantees;
//   observed what calls really did, derived from the journal (core/measures.mjs), never written here.
// The router does not choose a model name but a configuration: an access, at a reasoning effort.
// Declared capabilities, initial estimates and measured performance never share a field. No provider is known here.
import { need, id, text, list, int, number } from './validate.mjs'

export const OPERATIONAL = ['tools', 'resume', 'structured', 'cancel', 'telemetry']
const CREDENTIAL = /key|secret|password|credential|^token$|apitoken|authorization/i

/**
 * @typedef {{id: string, family?: string, version?: string, encoding?: string, capabilities: string[], contextWindow: number, efforts?: string[]}} Model
 * @typedef {{id: string, model: string, provider: string, adapter: string, kind: string, maxParallel: number, contextWindow?: number,
 *            operational?: Record<string, boolean>, efforts?: string[], price?: Record<string, any>, quotaUsed?: number,
 *            hardware?: {memoryMb?: number}, security?: {dataLeaves?: boolean, confinement?: any},
 *            estimates?: Record<string, {quality?: number, latencyMs?: number}>}} Access
 * @typedef {{models: Model[], accesses: Access[]}} Registry
 */

function noCredential(value, path) {
  if (!value || typeof value !== 'object') return
  for (const [key, v] of Object.entries(value)) {
    need(!CREDENTIAL.test(key), `registry: no credentials in a description (${path}.${key})`)
    noCredential(v, `${path}.${key}`)
  }
}

const unique = (items, what) => need(new Set(items.map(x => x.id)).size === items.length, `registry: duplicate ${what}`)

/** @param {Registry} registry The configurations the router may choose from. Throws on a description that makes no sense. */
export function expand(registry) {
  need(registry && Array.isArray(registry.models) && Array.isArray(registry.accesses) && registry.accesses.length, 'registry: models and at least one access')
  noCredential(registry, 'registry')
  unique(registry.models, 'model')
  unique(registry.accesses, 'access')
  for (const m of registry.models) {
    id(m.id, 'model')
    list(m.capabilities, 'model.capabilities')
    int(m.contextWindow, 'model.contextWindow', 1)
    list(m.efforts, 'model.efforts')
  }
  const all = registry.accesses.flatMap(a => {
    id(a.id, 'access')
    const model = /** @type {Model} */ (registry.models.find(m => m.id === a.model))
    need(model, `registry: unknown model: ${a.model}`)
    for (const key of ['provider', 'adapter', 'kind']) text(a[key], `access.${key}`)
    for (const key of Object.keys(a.operational ?? {})) need(OPERATIONAL.includes(key), `registry: unknown operational capability: ${key}`)
    const efforts = a.efforts?.length ? a.efforts : [null]
    for (const e of efforts) need(e === null || (model.efforts ?? []).includes(e), `registry: ${model.id} has no effort ${e}`)
    if (a.quotaUsed !== undefined) number(a.quotaUsed, 'access.quotaUsed', 0)
    if (a.hardware?.memoryMb !== undefined) number(a.hardware.memoryMb, 'access.hardware.memoryMb', 0)
    const { currency, ...rates } = a.price ?? {}
    if (a.price) text(currency, 'access.price.currency')
    return efforts.map(effort => {
      const estimate = a.estimates?.[effort ?? 'default'] ?? {}
      // Unknown stays absent: an access that says nothing about price or quota is not free and not unused.
      return {
        id: effort ? `${a.id}.${effort}` : a.id, group: a.id, effort, model: model.id, version: model.version ?? null,
        encoding: model.encoding ?? model.id, provider: a.provider, adapter: a.adapter, access: a.kind,
        capabilities: [...new Set([...model.capabilities, ...(a.operational?.tools ? ['tools'] : [])])],
        contextWindow: Math.min(model.contextWindow, a.contextWindow ?? model.contextWindow), maxParallel: int(a.maxParallel, 'access.maxParallel', 1),
        operational: a.operational ?? {},
        ...(a.price ? { price: rates, currency } : {}),
        ...(a.quotaUsed === undefined ? {} : { quotaUsed: a.quotaUsed }),
        ...(a.hardware ? { hardware: a.hardware } : {}),
        ...(a.security?.dataLeaves === undefined ? {} : { dataLeaves: a.security.dataLeaves }),
        ...(a.security?.confinement ? { confinement: a.security.confinement } : {}),
        ...(estimate.quality === undefined ? {} : { quality: estimate.quality }),
        ...(estimate.latencyMs === undefined ? {} : { latencyMs: estimate.latencyMs }),
      }
    })
  })
  unique(all, 'configuration')
  return all
}
