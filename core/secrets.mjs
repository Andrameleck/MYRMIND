// What may not be written down (issue #10). A secret that reaches a mission (an environment variable, a file the model read, a command that printed it, an error of a provider)
// must not be kept in the journal, in what is stored beside it, nor shown by the reports. Redaction is by VALUE and happens where things are written, never by field name:
// events carry structural fields called `token` or `key` that are not credentials.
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

/** The same value (plain data: objects, arrays, strings, numbers) with every string scrubbed. Anything else is returned as it is. */
export function redact(value, secrets = knownSecrets()) {
  if (typeof value === 'string') return scrub(value, secrets)
  if (Array.isArray(value)) return value.map(v => redact(v, secrets))
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redact(v, secrets)]))
  return value
}
