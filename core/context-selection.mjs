// What an action needs to be shown of the project's code (issue #29, mechanism `selection` of ADAPTIVE, independent of the order of the blocks, mechanism `context`).
//
// A table of INFORMATION NEEDS, by action, the same for every organisation and every provider: it is written from what the action does (core/runtime.mjs, strategies, adapters/agent.mjs),
// never from who runs it. The policy is conservative: the code is withheld, and replaced by the list of the files with their sizes, only where the action does not judge, change or
// plan from it, and only when nothing in the request points at it. Whatever is withheld stays one `read` away; the first `read` of such a call restores ALL of it (the adapter does that:
// the call is then what it was without the mechanism, plus the one turn). In doubt, the whole context. Nothing here calls a model.
import { registerRecommender } from './adaptive.mjs'

/**
 * What each action needs of the code of its task. `full`: it judges, changes or answers about the code: always shown. `on-demand`: a candidate to be withheld (see `decide`).
 * `none`: the action has no task, so no code of a task is shown to it today; nothing to select.
 * @type {Record<string, {code: 'full' | 'on-demand' | 'none', why: string}>}
 */
export const NEEDS = {
  produce: { code: 'full', why: 'writes the files of the task: it needs what they hold' },
  repair: { code: 'full', why: 'corrects a refused delivery: it needs the delivery and the refusal' },
  explore: { code: 'full', why: 'reports what the task asks of the project: it reads the project' },
  verify: { code: 'full', why: 'judges the delivery independently: it must see what it judges, whatever was shown to the author' },
  discuss: { code: 'full', why: 'gives a position "with what it rests on": the code may be that ground (conservative in this first policy)' },
  reply: { code: 'on-demand', why: 'answers a message: often from the task and the wiki, sometimes from the code' },
  consolidate: { code: 'none', why: 'summarises what is established (no task)' },
  organize: { code: 'none', why: 'says how the work is organised (no task)' },
  steer: { code: 'none', why: 'gives orders about the organisation (no task)' },
  decide: { code: 'none', why: 'chooses what to do next from what is perceived (no task)' },
  split: { code: 'none', why: 'splits a refused task from its title, files and domain given in the brief: it carries no task of its own, so no code is shown' },
  integrate: { code: 'none', why: 'run by the engine, no model' },
}

/**
 * Below this many characters of code, the code is never withheld. A chosen first value, NOT a measured optimum; it is journaled with every decision (`usage.selection.minChars`)
 * and reported (`contextSelection().threshold`), so that a later value can be compared with this one.
 * Where it comes from (docs/connaissance/contexte-selon-l-action.md, audit §2.4): 20 000 characters are about 5 000 tokens at 4 characters per token. Withholding C tokens pays only if the
 * share p of the calls that then read stays under C / (F + P), where F is the fixed cost of a call (the client adds a median 10 348 tokens, p10 4 426, p90 17 688) and P the prompt that
 * carries the code again (P >= C). At 5 000 tokens this gives p < 0.33 at the very best with the median F (0.53 with the p10 F): below it, even a model that never reads saves less than half
 * the median fixed cost of the call it may cost, and the break-even drops under a third. Above it, the room grows (40 000 characters: p < 0.49 at best).
 */
export const MIN_CODE_CHARS = 20000

/**
 * Whether the code is withheld for this call, and why not or why. Deterministic, from the call alone.
 * @param {{action: string, hasTask: boolean, pieces: [string, string, ...any[]][], files: {name: string, chars: number}[]}} input
 * @returns {{reduce: boolean, reason: string, shownChars: number}}
 */
export function decide({ action, hasTask, pieces, files }) {
  const shownChars = files.reduce((n, f) => n + f.chars, 0)
  const need = NEEDS[action]?.code
  if (!need) return { reduce: false, reason: 'unknown-action', shownChars }
  if (need === 'full') return { reduce: false, reason: 'action-needs-code', shownChars }
  if (need === 'none' || !hasTask) return { reduce: false, reason: 'no-task-code', shownChars }
  if (shownChars < MIN_CODE_CHARS) return { reduce: false, reason: 'small-code', shownChars }
  const request = pieces.filter(([name]) => name === 'messages').map(([, text]) => text).join('\n')
  if (!request.trim()) return { reduce: false, reason: 'no-request-found', shownChars }
  // The request is read for anything that points at the code: a path, a base name, a file-like word, a code fence, a line number. Any of them, and the code is shown.
  if (files.some(f => request.includes(f.name) || request.includes(f.name.split('/').at(-1) ?? f.name))) return { reduce: false, reason: 'request-names-a-file', shownChars }
  if (/\b[\w-]+\.[A-Za-z0-9]{1,6}\b|```|\bline \d+|\bfunction\b|\bmethod\b|\bbug\b|\berror\b|\bstack\b/i.test(request)) return { reduce: false, reason: 'request-points-at-code', shownChars }
  return { reduce: true, reason: 'answer-from-task-and-wiki', shownChars }
}

/** What stands in place of the code that is withheld: the files and their sizes, and how to ask for them. @param {{name: string, chars: number}[]} files */
export const manifest = files => `Files of the task (their content is not shown now; to see any of them put its path in "read"):\n${files.map(f => `${f.name} (${f.chars} characters)`).join('\n')}`

// In observe, the recommendation is the one the call would have followed. It is read from what the call journaled about itself; the saving is an upper bound in characters, never tokens saved.
registerRecommender('selection', { on: ['activation.finished'], recommend: ({ event }) => {
  const s = event.payload.usage?.selection
  if (!s || s.mode !== 'observe') return null
  return { subject: { activation: event.payload.activation, action: s.action }, recommended: { code: s.decision === 'reduce' ? 'withheld' : 'shown' },
    basis: { reason: s.reason, shownChars: s.shownChars, files: s.files },
    estimate: s.decision === 'reduce' ? { withheldCharsUpperBound: s.withheldChars, unit: 'characters not sent if no reading follows; a reading turn costs a call: not tokens saved' } : { withheldCharsUpperBound: 0, unit: 'characters' } }
} })
