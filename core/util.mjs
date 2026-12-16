// Deterministic helpers: no clock, no global randomness.
import { createHash } from 'node:crypto'

/** A value the journal can hold without changing it. */
export function assertPlain(value, path = 'payload') {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new TypeError(`${path}: not a finite number`)
    return
  }
  if (Array.isArray(value)) return value.forEach((v, i) => assertPlain(v, `${path}[${i}]`))
  if (typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    for (const [k, v] of Object.entries(value)) if (v !== undefined) assertPlain(v, `${path}.${k}`)
    return
  }
  throw new TypeError(`${path}: not a plain value`)
}

/** JSON with sorted keys. @returns {string} */
export function canonical(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null'
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  return `{${Object.keys(value).filter(k => value[k] !== undefined).sort().map(k => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`
}

export const hash = value => createHash('sha256').update(canonical(value)).digest('hex')

/** A number in [0, 1) that depends only on the parts. */
export const draw = (...parts) => parseInt(hash(parts).slice(0, 13), 16) / 2 ** 52

export const logicalClock = (start = 0) => {
  let t = start
  return { now: () => t, advance: to => { if (to > t) t = to } }
}
