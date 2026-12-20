// The order of the blocks of a prompt, so that what stays the same from one call to the next comes first (issue #28, mechanism `context` of ADAPTIVE).
//
// Three things are kept apart, and only the first is decided here:
//  - the text SENT: the same blocks, the same words; only the order changes. Nothing is removed. The volume sent does not change.
//  - the COMMON PREFIX between two successive calls on the same task: exact, from the two texts. It is a condition for a provider to reuse what it already read, not a reuse.
//  - the CACHE actually read: what the provider declares (`usage.cacheRead`). Whether it rewards a longer common prefix is the provider's, and is measured, never assumed.
// No saving is stated by this file: `economy` of the report says what was not measured.
//
// The stable order puts first what is the same from one call to the next on a task: the objective, then the project's files (the largest block, alphabetical, so that two calls
// that show the same files show them in the same order), then the task line (it names the revision, which changes at every repair). Everything else (instructions, history, messages,
// knowledge) follows, in the relative order it always had:
// the instructions keep their wording, their scope (each one applies to the call as before) and their order among themselves. Deterministic, no provider and no organisation named.
import { registerRecommender } from './adaptive.mjs'

/** Where a block goes: 0 the objective, 1 the project's files (marked `data` by the one who builds the prompt), 2 the task line, 3 the rest. The task line comes after the files because it names the revision, which changes at every repair. @param {[string, string, string?]} piece */
const rank = piece => piece[0] === 'objective' ? 0 : piece[2] === 'data' ? 1 : piece[0] === 'task' ? 2 : 3

/** The blocks in the stable order. A block is neither added nor removed, and the blocks of one rank keep the order they had. @template {[string, string, string?]} T @param {T[]} pieces @returns {T[]} */
export const stableOrder = pieces => pieces.map((piece, at) => ({ piece, at })).sort((a, b) => rank(a.piece) - rank(b.piece) || a.at - b.at).map(x => x.piece)

/** The length of what two texts start with in common. @param {string} a @param {string} b */
export function commonPrefix(a, b) {
  const n = Math.min(a.length, b.length)
  let i = 0
  while (i < n && a.charCodeAt(i) === b.charCodeAt(i)) i++
  return i
}

const join = pieces => pieces.map(([, text]) => text).join('\n\n')

/**
 * What the order did, or would have done, for one call: the text of the prompt in the historical order and in the stable order, against those of the previous call on the same task
 * (`before`, null for the first). Exact. Both are computed from the same selection of what is shown, whichever order was sent: `historical` are the blocks as they were built, `stable` the
 * blocks as the stable order sends them (the caller has already written the same chosen files in their stable form, see the adapter).
 * @param {[string, string, string?][]} historical the blocks in the order they were built @param {[string, string, string?][]} stable the blocks as `on` sends them @param {{historical: string, stable: string} | null} before
 * @returns {{texts: {historical: string, stable: string}, prefix: {historical: number, stable: number} | null}}
 */
export function orderOf(historical, stable, before) {
  const texts = { historical: join(historical), stable: join(stable) }
  return { texts, prefix: before ? { historical: commonPrefix(texts.historical, before.historical), stable: commonPrefix(texts.stable, before.stable) } : null }
}

// In observe, the recommendation is the order the call would have been sent in, with the common prefix it would have had. It is read from what the call journaled about itself.
registerRecommender('context', { on: ['activation.finished'], recommend: ({ event }) => {
  const order = event.payload.usage?.order
  if (!order || order.mode !== 'observe' || !order.prefix) return null
  return { subject: { activation: event.payload.activation }, recommended: { order: 'stable' },
    basis: { chars: order.chars, previous: true, prefixHistorical: order.prefix.historical, prefixStable: order.prefix.stable, note: 'common prefix with the previous call on the same task; not a cache reuse' },
    estimate: { commonPrefixCharsGained: order.prefix.stable - order.prefix.historical, unit: 'characters of common prefix, not tokens saved' } }
} })
