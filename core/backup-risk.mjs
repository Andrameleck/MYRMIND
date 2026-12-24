// The risk marking of the file backups (issue #18; docs/idees/marquage-sauvegardes-proposition.md). PURE: no file, no clock.
// A backup is a faithful copy of a file an agent replaced; the copy is never altered. This module only reads the text that is ALREADY in memory and counts INDICATORS of the shape of a credential, by category.
// What it keeps: counts per category, a count of files that could not be analysed. What it NEVER keeps: a value, an excerpt, a prefix, a hash, a line number, a name or a path.
// There is no "safe" state: no indicator found is not a proof that no secret is there (a password without a recognisable shape, a short or encoded or split secret are invisible to it).
export const DETECTOR = { name: 'myrmind-shapes', version: 1 }
export const FORMAT = 1
/** The largest file analysed (bytes). A larger one is counted as not analysable, not read. Threshold proposed in the document, to be confirmed. */
export const MAX_BYTES = 1024 * 1024

/** The longest line the NAME category examines (characters). A longer line is not examined and the file counts as incompletely analysed. Initial value, not calibrated. */
export const MAX_LINE = 2000

/**
 * The categories and the shape of each. The shapes mirror core/secrets.mjs (the engine's detector) but EVERY repetition is bounded, so that no input can make a match cost more than a fixed amount per starting position
 * (the unbounded form took 87 s on 1 MiB of the word "token" repeated). The NAME category looks for an assignment to a credential-like name with a value; it runs on one line at a time, never on the whole text.
 * @type {[string, RegExp][]}
 */
const SHAPES = [
  ['private-key-block', /-----BEGIN [A-Z ]{0,40}PRIVATE KEY-----/g],
  ['api-key-shape', /sk-[A-Za-z0-9_-]{16,200}/g],
  ['jwt-shape', /eyJ[A-Za-z0-9_-]{20,400}\.[A-Za-z0-9_-]{10,400}/g],
  ['github-token-shape', /gh[pousr]_[A-Za-z0-9]{20,255}/g],
  ['aws-key-shape', /AKIA[0-9A-Z]{16}/g],
]
const NAME_LINE = /^[ \t]{0,200}(?:export[ \t]+)?[A-Za-z0-9_.-]{0,60}(?:secret|passw(?:or)?d|api[_-]?key|credential|token)[A-Za-z0-9_.-]{0,60}[ \t]{0,20}[:=][ \t]{0,20}["']?[^\s"']{8,}/i
export const CATEGORY_NAMES = [...SHAPES.map(([name]) => name), 'credential-like-name']

/**
 * @param {Buffer} buffer the copy as it was read
 * @returns {{analysed: false} | {analysed: true, indicators: Record<string, number>, partial?: true}} `analysed: false`: binary, too large, not valid text, or the detector failed: nothing is claimed.
 *   `partial`: some line was too long for the NAME category and was not examined: the file counts as incompletely analysed.
 */
export function analyse(buffer) {
  try {
    if (!Buffer.isBuffer(buffer) || buffer.length > MAX_BYTES || buffer.includes(0)) return { analysed: false }
    const text = new TextDecoder('utf-8', { fatal: true }).decode(buffer)
    /** @type {Record<string, number>} */
    const indicators = {}
    for (const [name, shape] of SHAPES) { const n = (text.match(shape) ?? []).length; if (n) indicators[name] = n }
    let named = 0, partial = false
    for (const line of text.split('\n')) { if (line.length > MAX_LINE) partial = true; else if (NAME_LINE.test(line)) named++ }
    if (named) indicators['credential-like-name'] = named
    return partial ? { analysed: true, indicators, partial: true } : { analysed: true, indicators }
  } catch { return { analysed: false } }
}

/** A fresh index for an activation. Files are added one by one; `finalised` is set only by the end of the activation. */
export const emptyIndex = (mission, activation) => ({ format: FORMAT, detector: DETECTOR, mission, activation, finalised: false, files: 0, incomplete: 0, indicators: {} })

/** The index after one more copy was analysed. Returns a NEW object. A file that was not analysed, or only partly, counts as incomplete. @param {ReturnType<typeof emptyIndex>} index @param {ReturnType<typeof analyse>} result */
export function add(index, result) {
  const indicators = { ...index.indicators }
  if (result.analysed) for (const [k, n] of Object.entries(result.indicators)) indicators[k] = (indicators[k] ?? 0) + n
  const whole = result.analysed && !result.partial
  return { ...index, files: index.files + 1, incomplete: index.incomplete + (whole ? 0 : 1), indicators }
}

const count = (/** @type {any} */ n) => Number.isSafeInteger(n) && n >= 0
/** Whether a value read back is a structurally sound index: exact keys, known format and detector, plain counters, known categories only. Anything else is never read as an analysis. @param {any} x */
export function validIndex(x) {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return false
  const keys = Object.keys(x).sort().join()
  if (keys !== 'activation,detector,files,finalised,format,incomplete,indicators,mission') return false
  if (x.format !== FORMAT || x.detector?.name !== DETECTOR.name || x.detector?.version !== DETECTOR.version) return false
  if (typeof x.mission !== 'string' || typeof x.activation !== 'string' || typeof x.finalised !== 'boolean') return false
  if (!count(x.files) || !count(x.incomplete) || x.incomplete > x.files) return false
  if (!x.indicators || typeof x.indicators !== 'object' || Array.isArray(x.indicators)) return false
  return Object.entries(x.indicators).every(([k, n]) => CATEGORY_NAMES.includes(k) && count(n) && n > 0)
}

/**
 * The index to continue from when an activation is replayed (same activation id): a sound earlier index is continued, NEVER finalised by the replay itself; an earlier file that cannot be read as an index
 * is not discarded silently: the new index starts incomplete. `text`: the earlier file as read, or null when there is none.
 * @param {string | null} text
 */
export function seedIndex(text, mission, activation) {
  if (text === null) return emptyIndex(mission, activation)
  let earlier = null
  try { earlier = JSON.parse(text) } catch { /* unreadable: handled below */ }
  if (validIndex(earlier) && earlier.mission === mission && earlier.activation === activation) return { ...earlier, finalised: false }
  return { ...emptyIndex(mission, activation), files: 1, incomplete: 1 }
}

/**
 * The state to present, from the index alone. `null` (no index) is `not-analysed`; an index that is not structurally sound is `incomplete-or-failed`, never a complete analysis. An indicator is never hidden by an
 * incomplete analysis, and an incomplete analysis is never hidden by an indicator (`alsoIncomplete`). There is no state that means "safe".
 * @param {any} index
 */
export function riskState(index) {
  if (index === null || index === undefined) return { state: 'not-analysed', alsoIncomplete: false }
  if (!validIndex(index)) return { state: 'incomplete-or-failed', alsoIncomplete: true }
  const found = Object.keys(index.indicators).length > 0
  const incomplete = !index.finalised || index.incomplete > 0
  if (found) return { state: 'potential-secret-indicator', alsoIncomplete: incomplete }
  return { state: incomplete ? 'incomplete-or-failed' : 'no-indicator', alsoIncomplete: incomplete }
}

/** The state from the text of an index file as stored (`null`: no file). A truncated or unparsable file is `incomplete-or-failed`. @param {string | null} text */
export function riskStateOfText(text) {
  if (text === null) return riskState(null)
  try { return riskState(JSON.parse(text)) } catch { return { state: 'incomplete-or-failed', alsoIncomplete: true } }
}
