// What a failed check says about WHERE the fault is. Deterministic, no model: a few well-known signatures of the execution environment
// (name resolution, no network, a sandbox limit) are told apart from everything else, which is read as the product's own failure.
// A diagnosis is a lead given to the agent with the real output, never a verdict that excuses the work: the output is always passed on whole.
// The origin is `product` ONLY on positive evidence (a failing assertion, a failing test count, a syntax or reference error in the project's own code);
// `environment` and `permission` only on a known signature; anything else is `unknown`, said as such. An uncertain origin is never presented as established.
import { createHash } from 'node:crypto'

/** @typedef {{origin: 'product'|'environment'|'permission'|'timeout'|'unknown', certainty: 'established'|'uncertain', signals: {code: string, meaning: string}[], hint: string}} Diagnosis */

/** What a test run measured, when its output says so: counts of passing and failing tests. null when the output has no such figures. @returns {{pass: number, fail: number}|null} */
export function measure(output) {
  const t = String(output ?? '')
  const grab = re => { const m = re.exec(t); return m ? Number(m[1]) : null }
  const tap = [grab(/^# pass (\d+)/m), grab(/^# fail (\d+)/m)]
  if (tap[0] !== null && tap[1] !== null) return { pass: tap[0], fail: tap[1] }
  const jest = /Tests:\s+(?:(\d+) failed,\s*)?(?:(\d+) skipped,\s*)?(?:(\d+) passed,\s*)?\d+ total/.exec(t)
  if (jest) return { pass: Number(jest[3] ?? 0), fail: Number(jest[1] ?? 0) }
  const mocha = [grab(/(\d+) passing/), grab(/(\d+) failing/)]
  if (mocha[0] !== null) return { pass: mocha[0], fail: mocha[1] ?? 0 }
  const pytest = /=+ (?:(\d+) failed)?,? ?(?:(\d+) passed)?.* in [\d.]+s/.exec(t)
  if (pytest && (pytest[1] || pytest[2])) return { pass: Number(pytest[2] ?? 0), fail: Number(pytest[1] ?? 0) }
  const cargo = /test result: \w+\. (\d+) passed; (\d+) failed/.exec(t)
  if (cargo) return { pass: Number(cargo[1]), fail: Number(cargo[2]) }
  return null
}

/** A short fingerprint of WHAT failed, stable across runs: the lines that name an error, without numbers, durations, temporary paths or addresses.
 *  Two outputs with the same signature are the same failure for the purpose of deciding whether a repair changed anything. */
export function signature(output) {
  const lines = String(output ?? '').split('\n').map(l => l.trim()).filter(Boolean)
  const marks = lines.filter(l => /\b(not ok|FAIL|Error|AssertionError|Cannot find|expected|Expected|Unexpected|is not (?:a function|defined)|undefined|ENOENT|EAI_AGAIN|ECONN\w+|failing|failed)\b/.test(l))
  const norm = l => l.replace(/\/(?:tmp|sandbox|w)\/[^\s:)'"]*/g, '<path>').replace(/0x[0-9a-f]+/gi, '<hex>').replace(/\d+(?:\.\d+)?(?:ms| ms| s)?/g, '#').replace(/\s+/g, ' ').slice(0, 160)
  const core = [...new Set((marks.length ? marks : lines.slice(-5)).map(norm))].sort().slice(0, 8)
  return core.length ? createHash('sha1').update(core.join('\n')).digest('hex').slice(0, 12) : 'empty'
}

const SIGNATURES = [
  { code: 'EAI_AGAIN', re: /\bEAI_AGAIN\b/, meaning: 'name resolution failed (the resolver got no answer). In this sandbox only `localhost` resolves; any other host name can not.' },
  { code: 'ENOTFOUND', re: /\bENOTFOUND\b|getaddrinfo\s+(?:E[A-Z]+\s+)?\S+/, meaning: 'the host name is unknown here. The sandbox has no network: only `localhost` / 127.0.0.1 can be reached.' },
  { code: 'ENETUNREACH', re: /\b(?:ENETUNREACH|EHOSTUNREACH|ENETDOWN)\b/, meaning: 'no route: the sandbox has no network beyond the loopback of its own namespace.' },
  { code: 'ETIMEDOUT', re: /\bETIMEDOUT\b/, meaning: 'a connection timed out: nothing outside the sandbox answers.' },
  { code: 'bwrap', re: /\bbwrap: /, meaning: 'the sandbox itself failed to start the command.' },
  { code: 'ENOSPC', re: /\bENOSPC\b|No space left on device/, meaning: 'the throwaway disk of the sandbox is full.' },
  { code: 'EACCES', perm: true, re: /\b(?:EACCES|EPERM)\b|Permission denied|Operation not permitted/, meaning: 'an operation was refused for lack of permission (the sandbox allows writing only in the project copy and /tmp, and has no network).' },
  { code: 'EROFS', re: /\bEROFS\b|Read-only file system/, meaning: 'the command wrote to a read-only part of the sandbox (only the project copy and /tmp are writable).' },
]
// Not environment faults, but frequent confusions worth naming: the process is reachable but nothing accepted.
const LOOPBACK = { code: 'ECONNREFUSED', re: /\bECONNREFUSED\b/, meaning: 'a connection was refused: nothing listens at that address and port. Check the port, whether the server had started, and IPv4 against IPv6 (`localhost` is 127.0.0.1 here; `::1` is a different address, and a server that listens on 127.0.0.1 does not answer on ::1).' }

/** Positive evidence that the project's own code or tests failed (not merely that something exited non-zero). */
const PRODUCT = /AssertionError|^not ok \d+|^\s*(?:FAIL|✗|✖)\b|\bSyntaxError\b|\bReferenceError\b|\bTypeError\b|Cannot find module '\.{1,2}\/|ERR_MODULE_NOT_FOUND.*\.{1,2}\/|AssertionError \[ERR_ASSERTION\]|expected .* (?:to|but|received)|\d+ (?:failing|failed)/im

/** @param {{code: number | null, output: string, timedOut?: boolean}} run @returns {Diagnosis | null} null when the command passed */
export function diagnose({ code, output, timedOut = false }) {
  if (code === 0 && !timedOut) return null
  if (timedOut) return { origin: 'timeout', certainty: 'uncertain', signals: [{ code: 'timeout', meaning: 'the command did not finish within the time the sandbox allows; it was killed. A server or watcher that never exits, or an infinite loop, looks like this.' }], hint: 'The command was killed at its deadline: nothing it printed after that exists. Whether the cause is in the product or in the environment is not established.' }
  const text = String(output ?? '')
  const hits = [...SIGNATURES, LOOPBACK].filter(s => s.re.test(text))
  const signals = hits.map(s => ({ code: s.code, meaning: s.meaning }))
  const fail = measure(text)?.fail ?? 0
  const environment = hits.some(s => s.code !== 'ECONNREFUSED' && !s.perm)
  const permission = hits.some(s => s.perm)
  // `TypeError: fetch failed` is how Node reports any network failure: it says nothing about the product by itself.
  const product = fail > 0 || PRODUCT.test(text.split('\n').filter(l => !/fetch failed/.test(l)).join('\n'))
  // Evidence of both kinds, or of neither, is not a diagnosis: it is said unknown.
  if (environment && product) return { origin: 'unknown', certainty: 'uncertain', signals, hint: 'The output shows both a failing test and a symptom of the execution environment; which one causes the failure is not established.' }
  if (environment) return { origin: 'environment', certainty: 'established', signals, hint: 'This looks like a limit of the execution environment (no network, a name that does not resolve), not necessarily a defect of the product. Do not rewrite working code to get around it: avoid depending on what the sandbox does not offer, or say so.' }
  if (permission) return { origin: 'permission', certainty: 'established', signals, hint: 'An operation was refused for lack of permission: widening permissions is not something this loop does. Work within the project copy, or ask the person.' }
  if (product) return { origin: 'product', certainty: 'established', signals, hint: signals.length ? 'The failure involves a refused connection together with a failing test; it is read as the product\'s own behaviour (the sandbox resolves `localhost` and allows the loopback).' : '' }
  return { origin: 'unknown', certainty: 'uncertain', signals, hint: hits.length ? 'A connection was refused, but nothing shows whether the server was never started (the product) or the environment prevented it; the origin is not established.' : 'The command failed and nothing in its output shows whether the product or the environment is at fault; the origin is not established.' }
}

/** The text given to the agent that must repair: the real output, the exit code and the context, and the diagnosis when there is one. */
/** @param {{command: string, code: number | null, output: string, timedOut?: boolean, ms?: number | null}} o */
export function describeFailure({ command, code, output, timedOut = false, ms = null }) {
  const d = diagnose({ code, output, timedOut })
  const head = `Command \`${command}\` exited with ${timedOut ? 'a timeout (killed)' : `code ${code}`}${ms === null ? '' : ` after ${(ms / 1000).toFixed(1)} s`}, in a sandbox with no network where \`localhost\` resolves to 127.0.0.1 only.`
  const diag = d && d.origin === 'unknown' ? `\nDiagnosis by the engine: origin NOT established (unknown). ${d.hint}` : d && d.signals.length ? `\nDiagnosis by the engine (${d.origin}): ${d.signals.map(s => `${s.code}: ${s.meaning}`).join(' ')} ${d.hint}`.trimEnd() : d?.hint ? `\n${d.hint}` : ''
  return { d, text: `${head}${diag}\nOutput (end):\n${String(output ?? '').slice(-3000)}` }
}
