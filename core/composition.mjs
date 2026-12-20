// What the input of a call to a model is made of, as far as MYRMIND composes it. The text sent is not changed by measuring it.
//
// Exact: the characters of each block of the prompt, since they are the text itself. Estimated: tokens, as characters / 4 (the estimate the context packet already
// uses; it is not the tokenizer of any provider). Unavailable: what the client or the provider adds on its own (its system prompt, tool definitions, the history of a
// resumed session, hidden context). That is not decomposed: it can only be stated as what remains of the measured input once what MYRMIND sent is taken away.
// A block is counted once: the blocks and the separators between them are the prompt, with no overlap.

/** The classes of the input, in the order they are reported. `unattributed` is text that could not be split into a known class: it is never guessed. */
export const INPUT_CLASSES = ['engine', 'objective', 'task', 'organisation', 'wiki', 'messages', 'code', 'history', 'skills', 'unattributed']
/** Those the context packet builds (its own estimate, `contextAdded`, covers exactly these and their separators). */
export const CONTEXT_CLASSES = ['objective', 'task', 'messages', 'wiki']
const SEPARATOR = 2 // '\n\n'

/**
 * The pieces of `call.prompt`, as `[class, text]`: split by the parts the runtime says it built, if they add up to the text; else the whole, unattributed.
 * @param {{prompt?: string, promptParts?: {name: string, chars: number}[]}} call @returns {[string, string][]}
 */
export function splitPrompt(call) {
  const prompt = String(call.prompt ?? '')
  if (!prompt) return []
  const parts = call.promptParts
  if (Array.isArray(parts) && parts.length && parts.reduce((n, p) => n + p.chars, 0) + SEPARATOR * (parts.length - 1) === prompt.length) {
    let at = 0
    return parts.map(p => { const text = prompt.slice(at, at + p.chars); at += p.chars + SEPARATOR; return /** @type {[string, string]} */ ([p.name, text]) })
  }
  return [['unattributed', prompt]]
}

/**
 * The composition of the prompt as it ended, and of everything the client was asked, attempt by attempt.
 * An attempt is one invocation of the client: a first request, a request that carries the files asked for, a new request after a lost session, a request that failed.
 * That a provider received a request that failed is not observable: an attempt is not a confirmed reception, and `answered` says only that an answer came back.
 * @param {[string, string, string?][]} pieces non-empty pieces, in the order they were joined
 * @param {{pieces: number, chars: number, answered: boolean, declared: boolean}[]} attempts each says how many of the pieces it carried (the first ones), its length,
 *   whether an answer came back and whether that answer declared its input @returns {Composition}
 */
export function composition(pieces, attempts) {
  const classOf = name => INPUT_CLASSES.includes(name) ? name : 'unattributed'
  const zero = () => Object.fromEntries(INPUT_CLASSES.map(k => [k, 0]))
  const chars = zero()
  for (const [name, text] of pieces) chars[classOf(name)] += text.length
  const separators = SEPARATOR * Math.max(0, pieces.length - 1)
  const total = Object.values(chars).reduce((a, b) => a + b, 0) + separators
  const context = pieces.filter(([name]) => CONTEXT_CLASSES.includes(name))
  // What was sent in all, by class: each attempt carried the pieces it was made with, and the separators between them.
  const sent = zero()
  let sentSeparators = 0
  for (const at of attempts) {
    pieces.slice(0, at.pieces).forEach(([name, text]) => { sent[classOf(name)] += text.length })
    sentSeparators += SEPARATOR * Math.max(0, at.pieces - 1)
  }
  const sentChars = Object.values(sent).reduce((a, b) => a + b, 0) + sentSeparators
  const reached = attempts.length > 0
  // The final prompt is the last attempt's: what was sent more than once is what the attempts carried beyond one copy of it.
  const resent = Object.fromEntries(INPUT_CLASSES.map(k => [k, reached ? sent[k] - chars[k] : 0]))
  return { version: 2, basis: 'characters exact; tokens estimated as characters / 4', chars, separators, total, contextChars: context.reduce((n, [, text]) => n + text.length, 0) + SEPARATOR * Math.max(0, context.length - 1),
    requests: attempts.length, answered: attempts.filter(a => a.answered).length, declared: attempts.filter(a => a.declared).length,
    sentChars, sentByClass: sent, sentSeparators, resentChars: reached ? sentChars - total : 0, resentByClass: resent, resentSeparators: reached ? sentSeparators - separators : 0,
    unconfirmedChars: attempts.filter(a => !a.answered).reduce((n, a) => n + a.chars, 0) }
}

/** @typedef {{version: number, basis: string, chars: Record<string, number>, separators: number, total: number, contextChars: number, requests: number, answered: number, declared: number,
 *   sentChars: number, sentByClass: Record<string, number>, sentSeparators: number, resentChars: number, resentByClass: Record<string, number>, resentSeparators: number, unconfirmedChars: number}} Composition */

/** The estimate of tokens of a text of this many characters: the same as the context packet's. */
export const estimateTokens = chars => Math.ceil(chars / 4)
