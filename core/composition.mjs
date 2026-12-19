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
 * The composition of the first request of a call and what was sent in all of them.
 * `sent` is the length of each request the adapter made (a client that is asked for files sees the prompt again, with them): that is the adapter's requests,
 * not the internal requests of a provider, which are not observable.
 * @param {[string, string][]} pieces non-empty pieces, in the order they were joined @param {number[]} sent @returns {Composition}
 */
export function composition(pieces, sent) {
  const chars = Object.fromEntries(INPUT_CLASSES.map(k => [k, 0]))
  for (const [name, text] of pieces) chars[INPUT_CLASSES.includes(name) ? name : 'unattributed'] += text.length
  const separators = SEPARATOR * Math.max(0, pieces.length - 1)
  const total = Object.values(chars).reduce((a, b) => a + b, 0) + separators
  const context = pieces.filter(([name]) => CONTEXT_CLASSES.includes(name))
  const sentChars = sent.reduce((a, b) => a + b, 0)
  return { version: 1, basis: 'characters exact; tokens estimated as characters / 4', chars, separators, total, requests: sent.length, sentChars, resentChars: sentChars - total,
    contextChars: context.reduce((n, [, text]) => n + text.length, 0) + SEPARATOR * Math.max(0, context.length - 1) }
}

/** @typedef {{version: number, basis: string, chars: Record<string, number>, separators: number, total: number, requests: number, sentChars: number, resentChars: number, contextChars: number}} Composition */

/** The estimate of tokens of a text of this many characters: the same as the context packet's. */
export const estimateTokens = chars => Math.ceil(chars / 4)
