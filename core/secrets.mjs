// What may not be written down (issue #10). A secret that reaches a mission (an environment variable, a file the model read, a command that printed it, an error of a provider)
// must not be kept in the journal, in what is stored beside it, nor shown by the reports. Detection is by VALUE: events carry structural fields called `token` or `key` that are not
// credentials. What is DONE with a detected value depends on the class of the field that holds it, because protecting data must never change what the engine does:
//   descriptive  free text for people (a summary, a title, a reason, an output): the secret is masked, the text goes on
//   structural   an identifier, a path, a hash, a key of an object, an enumerated value: never modified. A secret found there REFUSES the command, said without the value
//   executable   a command, a check, a test: never modified, never executed from a masked copy. A secret found there REFUSES the command, said without the value
// A field that is not listed as descriptive or executable is structural: an unknown field fails closed (a visible refusal) rather than open (a leak) or silently altered.
// What is recognised: the shapes of common credentials, the value of any environment variable whose NAME says it is one, and the values registered by the code that read a key.
// What is not: a secret with no recognisable shape that nobody registered and that is not in the environment. That limit is the detector's, said here rather than hidden.
export const MASK = '[redacted]'

const SHAPES = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)|sk-[A-Za-z0-9_-]{16,}|eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}(?:\.[A-Za-z0-9_-]*)?|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|Bearer\s+[A-Za-z0-9._~+/=-]{20,}/g
/** The name of an environment variable that holds a credential. 'tokens' (a budget) is not one; 'AUTH_TOKEN' is. */
const NAME = /key|secret|passw|credential|authorization|token$|^auth(?!or)/i
const MIN = 12 // a shorter value is more likely a flag or a word than a credential, and masking it everywhere would corrupt the journal

const registered = new Set()
/** The code that reads a key from anywhere (a configuration, a keychain) says so: its value is masked wherever it appears. */
export function registerSecret(value) { if (typeof value === 'string' && value.length >= MIN && !/\s/.test(value)) registered.add(value) }

/** The literal values to mask now. @param {Record<string, string|undefined>} env */
export function knownSecrets(env = process.env) {
  const found = new Set(registered)
  for (const [name, value] of Object.entries(env)) if (NAME.test(name) && typeof value === 'string' && value.length >= MIN && !/\s/.test(value) && !value.startsWith('/')) found.add(value)
  return [...found].sort((a, b) => b.length - a.length)
}

/** A string without the secrets it held. */
export function scrub(text, secrets = knownSecrets()) {
  let out = text.replace(SHAPES, MASK)
  for (const s of secrets) if (out.includes(s)) out = out.split(s).join(MASK)
  return out
}

export const EXECUTABLE = new Set(['command', 'check', 'test', 'argv', 'args', 'script'])
export const DESCRIPTIVE = new Set(['objective', 'title', 'text', 'summary', 'report', 'lesson', 'reason', 'reasons', 'why', 'note', 'blocked', 'question', 'content', 'message', 'body',
  'description', 'rationale', 'output', 'evidence', 'options', 'constraints', 'dissent', 'avoid', 'reject', 'decision', 'answer', 'statement'])

/**
 * Protects a payload by the class of its fields. Returns the payload with descriptive text masked, and the places where a secret sits in a field that must not be altered.
 * A place is described without any value; the key of an object that is itself a secret appears as `[key]`.
 * @returns {{value: any, refused: {path: string, class: 'structural'|'executable'}[], masked: number}}
 */
export function protect(payload, secrets = knownSecrets()) {
  const refused = []
  let masked = 0
  const clean = text => scrub(text, secrets)
  const walk = (value, path, kind) => {
    if (typeof value === 'string') {
      const out = clean(value)
      if (out === value) return value
      if (kind === 'descriptive') { masked++; return out }
      refused.push({ path, class: kind })
      return value
    }
    if (Array.isArray(value)) return value.map((v, i) => walk(v, `${path}[${i}]`, kind))
    if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) return Object.fromEntries(Object.entries(value).map(([k, v]) => {
      const bad = clean(k) !== k
      const own = EXECUTABLE.has(k) ? 'executable' : DESCRIPTIVE.has(k) ? 'descriptive' : null
      if (bad) refused.push({ path: `${path}.[key]`.replace(/^\./, ''), class: 'structural' })
      return [k, walk(v, `${path}.${bad ? '[key]' : k}`.replace(/^\./, ''), own ?? (kind === 'descriptive' ? 'structural' : kind))]
    }))
    return value
  }
  return { value: walk(payload, '', 'structural'), refused, masked }
}

/** The same value (plain data: objects, arrays, strings, numbers) with every string scrubbed. Anything else is returned as it is. */
export function redact(value, secrets = knownSecrets()) {
  if (typeof value === 'string') return scrub(value, secrets)
  if (Array.isArray(value)) return value.map(v => redact(v, secrets))
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redact(v, secrets)]))
  return value
}

/**
 * The sessions to keep: a session is a handle to resume with, so it is never rewritten. An entry that holds a secret is left out (that session will not resume) and counted.
 * @param {Iterable<[string, any]>} sessions @returns {{kept: Record<string, any>, dropped: number}}
 */
export function keepSessions(sessions, secrets = knownSecrets()) {
  const kept = {}
  let dropped = 0
  for (const [key, value] of sessions) {
    const line = JSON.stringify([key, value])
    if (scrub(line, secrets) === line) kept[key] = value; else dropped++
  }
  return { kept, dropped }
}
