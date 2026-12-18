// What a command that the engine ran can be said to demonstrate. A command that cannot depend on the project (`true`, `exit 0`, `echo ok`,
// `sleep`, an empty condition) exiting with 0 shows that the shell works, nothing about the work: it is a trivial check, never a proof of
// correctness. This is a bound, not a guarantee: a command that runs something of the project can still check little, and only an
// evaluation made from outside knows how much.

const PLAIN = new Set(['true', ':', 'false', 'exit', 'echo', 'printf', 'sleep', 'test', 'cd', 'pwd', 'date', 'whoami', 'env', 'ls', 'cat', 'type', 'command'])
const ALWAYS = /^\[\s*(?:1|0|true|"?[a-z0-9]*"?)\s*(?:=|==|-eq)\s*(?:1|0|true|"?[a-z0-9]*"?)\s*\]$/i

/** True when no part of the command can depend on the project's behaviour: every segment is a plain shell word, or a comparison of constants.
 *  @param {string} command @param {(path: string) => boolean} [exists] kept for callers that know the project; not needed for the bound */
export function trivialCheck(command, exists = () => false) {
  void exists
  const segments = String(command).split(/&&|\|\||;|\n|\|/).map(s => s.trim()).filter(Boolean)
  if (!segments.length) return true
  return segments.every(segment => {
    if (ALWAYS.test(segment)) return true
    const words = segment.replace(/^!\s*/, '').split(/\s+/)
    if (!PLAIN.has(words[0] ?? '')) return false
    // `cat file`, `ls dir`, `test -f file` look at the project, but only at its existence, which shows no behaviour; a substitution may hide a real command.
    return !words.slice(1).some(w => /\$\(|`/.test(w))
  })
}
