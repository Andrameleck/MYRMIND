// What a failed check says about WHERE the fault is. Deterministic, no model: a few well-known signatures of the execution environment
// (name resolution, no network, a sandbox limit) are told apart from everything else, which is read as the product's own failure.
// A diagnosis is a lead given to the agent with the real output, never a verdict that excuses the work: the output is always passed on whole.

/** @typedef {{origin: 'product'|'environment'|'timeout', signals: {code: string, meaning: string}[], hint: string}} Diagnosis */

const SIGNATURES = [
  { code: 'EAI_AGAIN', re: /\bEAI_AGAIN\b/, meaning: 'name resolution failed (the resolver got no answer). In this sandbox only `localhost` resolves; any other host name can not.' },
  { code: 'ENOTFOUND', re: /\bENOTFOUND\b|getaddrinfo\s+(?:E[A-Z]+\s+)?\S+/, meaning: 'the host name is unknown here. The sandbox has no network: only `localhost` / 127.0.0.1 can be reached.' },
  { code: 'ENETUNREACH', re: /\b(?:ENETUNREACH|EHOSTUNREACH|ENETDOWN)\b/, meaning: 'no route: the sandbox has no network beyond the loopback of its own namespace.' },
  { code: 'ETIMEDOUT', re: /\bETIMEDOUT\b/, meaning: 'a connection timed out: nothing outside the sandbox answers.' },
  { code: 'bwrap', re: /\bbwrap: /, meaning: 'the sandbox itself failed to start the command.' },
  { code: 'ENOSPC', re: /\bENOSPC\b|No space left on device/, meaning: 'the throwaway disk of the sandbox is full.' },
  { code: 'EROFS', re: /\bEROFS\b|Read-only file system/, meaning: 'the command wrote to a read-only part of the sandbox (only the project copy and /tmp are writable).' },
]
// Not environment faults, but frequent confusions worth naming: the process is reachable but nothing accepted.
const LOOPBACK = { code: 'ECONNREFUSED', re: /\bECONNREFUSED\b/, meaning: 'a connection was refused: nothing listens at that address and port. Check the port, whether the server had started, and IPv4 against IPv6 (`localhost` is 127.0.0.1 here; `::1` is a different address, and a server that listens on 127.0.0.1 does not answer on ::1).' }

/** @param {{code: number | null, output: string, timedOut?: boolean}} run @returns {Diagnosis | null} null when the command passed */
export function diagnose({ code, output, timedOut = false }) {
  if (code === 0 && !timedOut) return null
  if (timedOut) return { origin: 'timeout', signals: [{ code: 'timeout', meaning: 'the command did not finish within the time the sandbox allows; it was killed. A server or watcher that never exits, or an infinite loop, looks like this.' }], hint: 'The command was killed at its deadline: nothing it printed after that exists.' }
  const text = String(output ?? '')
  const signals = [...SIGNATURES, LOOPBACK].filter(s => s.re.test(text)).map(s => ({ code: s.code, meaning: s.meaning }))
  const environment = signals.some(s => s.code !== 'ECONNREFUSED')
  return { origin: environment ? 'environment' : 'product', signals,
    hint: environment ? 'This looks like a limit of the execution environment (no network, a name that does not resolve), not necessarily a defect of the product. Do not rewrite working code to get around it: avoid depending on what the sandbox does not offer, or say so.'
      : signals.length ? 'The failure involves a refused connection; this is read as the product\'s own behaviour (the sandbox does resolve `localhost` and allows the loopback).' : '' }
}

/** The text given to the agent that must repair: the real output, the exit code and the context, and the diagnosis when there is one. */
/** @param {{command: string, code: number | null, output: string, timedOut?: boolean, ms?: number | null}} o */
export function describeFailure({ command, code, output, timedOut = false, ms = null }) {
  const d = diagnose({ code, output, timedOut })
  const head = `Command \`${command}\` exited with ${timedOut ? 'a timeout (killed)' : `code ${code}`}${ms === null ? '' : ` after ${(ms / 1000).toFixed(1)} s`}, in a sandbox with no network where \`localhost\` resolves to 127.0.0.1 only.`
  const diag = d && d.signals.length ? `\nDiagnosis by the engine (${d.origin}): ${d.signals.map(s => `${s.code}: ${s.meaning}`).join(' ')} ${d.hint}`.trimEnd() : d?.hint ? `\n${d.hint}` : ''
  return { d, text: `${head}${diag}\nOutput (end):\n${String(output ?? '').slice(-3000)}` }
}
