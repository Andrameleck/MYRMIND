// The risk marking of the file backups (issue #18; docs/idees/marquage-sauvegardes-proposition.md). PURE: no file, no clock.
// A backup is a faithful copy of a file an agent replaced; the copy is never altered. This module only reads the text that is ALREADY in memory and counts INDICATORS of the shape of a credential, by category.
// What it keeps: counts per category, a count of files that could not be analysed. What it NEVER keeps: a value, an excerpt, a prefix, a hash, a line number, a name or a path.
// There is no "safe" state: no indicator found is not a proof that no secret is there (a password without a recognisable shape, a short or encoded or split secret are invisible to it).
export const DETECTOR = { name: 'myrmind-shapes', version: 1 }
export const FORMAT = 1
/** The largest file analysed (bytes). A larger one is counted as not analysable, not read. Threshold proposed in the document, to be confirmed. */
export const MAX_BYTES = 1024 * 1024

/** The categories and the shape of each. The shapes mirror core/secrets.mjs (the engine's detector); the NAME category looks for an assignment to a credential-like name with a value. */
/** @type {[string, RegExp][]} */
const CATEGORIES = [
  ['private-key-block', /-----BEGIN [A-Z ]*PRIVATE KEY-----/g],
  ['api-key-shape', /sk-[A-Za-z0-9_-]{16,}/g],
  ['jwt-shape', /eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}/g],
  ['github-token-shape', /gh[pousr]_[A-Za-z0-9]{20,}/g],
  ['aws-key-shape', /AKIA[0-9A-Z]{16}/g],
  ['credential-like-name', /^[ \t]*(?:export[ \t]+)?[A-Za-z0-9_.-]*(?:secret|passw(?:or)?d|api[_-]?key|credential|token)[A-Za-z0-9_.-]*[ \t]*[:=][ \t]*["']?[^\s"']{8,}/gim],
]
export const CATEGORY_NAMES = CATEGORIES.map(([name]) => name)

/**
 * @param {Buffer} buffer the copy as it was read
 * @returns {{analysed: false} | {analysed: true, indicators: Record<string, number>}} `analysed: false`: binary, too large, not valid text, or the detector failed: nothing is claimed
 */
export function analyse(buffer) {
  try {
    if (!Buffer.isBuffer(buffer) || buffer.length > MAX_BYTES || buffer.includes(0)) return { analysed: false }
    const text = new TextDecoder('utf-8', { fatal: true }).decode(buffer)
    /** @type {Record<string, number>} */
    const indicators = {}
    for (const [name, shape] of CATEGORIES) { const n = (text.match(shape) ?? []).length; if (n) indicators[name] = n }
    return { analysed: true, indicators }
  } catch { return { analysed: false } }
}

/** A fresh index for an activation. Files are added one by one; `finalised` is set only by the end of the activation. */
export const emptyIndex = (mission, activation) => ({ format: FORMAT, detector: DETECTOR, mission, activation, finalised: false, files: 0, incomplete: 0, indicators: {} })

/** The index after one more copy was analysed. Returns a NEW object. @param {ReturnType<typeof emptyIndex>} index @param {ReturnType<typeof analyse>} result */
export function add(index, result) {
  const indicators = { ...index.indicators }
  if (result.analysed) for (const [k, n] of Object.entries(result.indicators)) indicators[k] = (indicators[k] ?? 0) + n
  return { ...index, files: index.files + 1, incomplete: index.incomplete + (result.analysed ? 0 : 1), indicators }
}

/**
 * The state to present, from the index alone. `null` (no index) is `not-analysed`. An indicator is never hidden by an incomplete analysis, and an incomplete analysis is never hidden by an indicator
 * (`alsoIncomplete`). There is no state that means "safe".
 * @param {ReturnType<typeof emptyIndex> | null | undefined} index
 */
export function riskState(index) {
  if (!index || index.format !== FORMAT) return { state: 'not-analysed', alsoIncomplete: false }
  const found = Object.keys(index.indicators ?? {}).length > 0
  const incomplete = !index.finalised || index.incomplete > 0
  if (found) return { state: 'potential-secret-indicator', alsoIncomplete: incomplete }
  return { state: incomplete ? 'incomplete-or-failed' : 'no-indicator', alsoIncomplete: incomplete }
}
