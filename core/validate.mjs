// Value checks. A well-formed but meaningless value is refused too.

/** What a command changes; the engine makes events of them. @typedef {{type: string, version: number, payload: any, mode?: string}} Change */

export class Reject extends Error {}

export function need(condition, why) {
  if (!condition) throw new Reject(why)
}
export const text = (v, name) => { need(typeof v === 'string' && v.trim() !== '', `${name}: non-empty text required`); return v }
export const id = (v, name) => { need(typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(v), `${name}: invalid identifier`); return v }
export const list = (v, name) => { need(v === undefined || Array.isArray(v), `${name}: list required`); return (v ?? []).map(x => text(x, name)) }
export const number = (v, name, min) => { need(typeof v === 'number' && Number.isFinite(v) && v >= min, `${name}: number of at least ${min} required`); return v }
export const int = (v, name, min) => { need(Number.isSafeInteger(v) && v >= min, `${name}: integer of at least ${min} required`); return v }
