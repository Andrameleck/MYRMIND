// The universal registry of cognitive resources. Three things are kept apart:
//   models   what a model is able to do, whoever serves it;
//   accesses one way of reaching a model, with its own costs, quota, limits and guarantees;
//   observed what calls really did, derived from the journal (core/measures.mjs), never written here.
// The router does not choose a model name but a configuration: an access, at a reasoning effort.
// Declared capabilities, initial estimates and measured performance never share a field. No provider is known here.
import { operationsFor } from './operations.mjs'
import { need, id, text, list, int, number } from './validate.mjs'

export const OPERATIONAL = ['tools', 'resume', 'structured', 'cancel', 'telemetry']
// How what a model decides gets done: managed, MYRMIND does it from the model's text; native, the client's own tools work
// in a private copy of the project; hybrid, native tools to look and try, and the changes still pass through MYRMIND.
export const MODALITIES = ['managed', 'native', 'hybrid']
const CREDENTIAL = /key|secret|password|credential|^token$|apitoken|authorization/i

/**
 * @typedef {{id: string, family?: string, version?: string, encoding?: string, capabilities: string[], contextWindow: number, efforts?: string[]}} Model
 * @typedef {{id: string, model: string, provider: string, adapter: string, kind: string, maxParallel: number, contextWindow?: number, modalities?: string[],
 *            operational?: Record<string, boolean>, efforts?: string[], price?: Record<string, any>, quotaUsed?: number,
 *            hardware?: {memoryMb?: number}, security?: {dataLeaves?: boolean, confinement?: any, sandboxed?: boolean},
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
    const modalities = a.modalities?.length ? a.modalities : ['managed']
    for (const m of modalities) need(MODALITIES.includes(m), `registry: unknown modality: ${m}`)
    need(new Set(modalities).size === modalities.length, 'registry: a modality twice')
    need(modalities.every(m => m === 'managed') || a.operational?.tools === true, `registry: ${a.id} has no native tools to offer`)
    return efforts.flatMap(effort => modalities.map(modality => {
      const estimate = a.estimates?.[effort ?? 'default'] ?? {}
      // Unknown stays absent: an access that says nothing about price or quota is not free and not unused.
      return {
        id: [a.id, effort, modalities.length > 1 || modality !== 'managed' ? modality : null].filter(Boolean).join('.'), group: a.id, effort, modality, model: model.id, version: model.version ?? null,
        encoding: model.encoding ?? model.id, provider: a.provider, adapter: a.adapter, access: a.kind,
        capabilities: [...new Set([...model.capabilities, ...(modality === 'managed' ? [] : ['tools'])])],
        operations: operationsFor(modality),
        contextWindow: Math.min(model.contextWindow, a.contextWindow ?? model.contextWindow), maxParallel: int(a.maxParallel, 'access.maxParallel', 1),
        operational: a.operational ?? {},
        ...(a.price ? { price: rates, currency } : {}),
        ...(a.quotaUsed === undefined ? {} : { quotaUsed: a.quotaUsed }),
        ...(a.hardware ? { hardware: a.hardware } : {}),
        ...(a.security?.dataLeaves === undefined ? {} : { dataLeaves: a.security.dataLeaves }),
        // What a client with tools can do is held by the sandbox MYRMIND puts it in, so the access has to say it has one.
        ...(modality !== 'managed' && a.security?.sandboxed ? { confinement: { shell: true, toolList: true, writeConfinement: 'worktree', readConfinement: true, resume: a.operational?.resume === true } }
          : a.security?.confinement ? { confinement: a.security.confinement } : {}),
        ...(estimate.quality === undefined ? {} : { quality: estimate.quality }),
        ...(estimate.latencyMs === undefined ? {} : { latencyMs: estimate.latencyMs }),
      }
    }))
  })
  unique(all, 'configuration')
  return all
}
