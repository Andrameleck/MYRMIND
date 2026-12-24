// What the view says about a mission that the engine left open for inactivity (issue #67). Pure functions: no VS Code, no engine, no I/O.
// The engine already computes `suspended` (app/mission.mjs): the last suspension of an open mission, until an activation starts again. A pause is NOT recorded by the engine
// (the mission is left open, nothing is written), so it can not be told from a mission that stopped for another reason: this file never claims a pause.
const CAUSES = { inactivity: 'nothing happened for as long as the policy of the mission was ready to wait', interrupted: 'it was interrupted before any task started' }
const clip = (text, n) => { const t = String(text ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t }
// What the engine wrote is shown as data: a fence in it can neither close nor open the ```ask block that offers the action.
const plain = text => clip(text, 300).replace(/`/g, "'")

const RESUME = 'Resume this mission (recommended)'
const LEAVE = 'Leave it suspended'

/** The words about a suspended mission. `actionable`: offer the resume question (the latest mission of the conversation, nothing running). */
function suspensionText(s, { actionable }) {
  const cause = CAUSES[s?.cause] ?? (s?.cause ? `cause: ${plain(s.cause)}` : 'the engine left it open')
  const facts = [Number.isFinite(s?.epochs) ? `${s.epochs} step(s)` : null, Number.isFinite(s?.elapsedMs) ? `${Math.round(s.elapsedMs / 1000)} s` : null].filter(Boolean)
  const lines = [`**Suspended** — not finished, not running, and it can be resumed with the same mission.`, `Why: ${cause}${s?.reason ? ` (${plain(s.reason)})` : ''}.${facts.length ? ` Reached: ${facts.join(', ')}.` : ''}${s?.residualRisk ? ` Residual risk: ${plain(s.residualRisk)}.` : ''}`,
    'Resuming rebuilds the local state from the journal. It does not start a new mission, repeat finished work or erase the conversation, and it does not restore a remote session that only the provider held.']
  if (!actionable) return lines.join('\n\n')
  return `${lines.join('\n\n')}\n\n\`\`\`ask\n${JSON.stringify([{ question: 'Resume this mission?', options: [RESUME, LEAVE] }])}\n\`\`\``
}

/** The answer of the person, read by its last words, as the page sends it ("1. question → option"). Anything else is not an answer to this question. */
function answerOf(text) {
  const say = String(text ?? '').split('→').pop().trim()
  if (say === RESUME) return 'resume'
  if (say === LEAVE) return 'leave'
  return null
}

/**
 * The mission whose resumption is offered: the LAST of the conversation, if it is suspended, not closed, and nothing is running. At most one, never while a run is in progress.
 * @param {{mission: string, status?: string|null, suspended?: object|null}[]} missions in the order of the conversation
 */
function resumable(missions, { running }) {
  if (running) return null
  const last = missions.at(-1)
  return last && !last.status && last.suspended ? last.mission : null
}

/** The closing status of a mission as a person reads it. An unknown status is shown as it is, never guessed. A pause has none: it writes nothing. */
const TERMINAL = { SUCCESS: 'Completed', FAILED: 'Failed', CANCELLED: 'Cancelled' }
const terminalLabel = status => TERMINAL[status] ?? String(status)

/** One launch at a time, decided SYNCHRONOUSLY: a second call that arrives while the first is still preparing (consent, configuration) is refused, not queued. */
function singleFlight(fn) {
  let busy = false
  const wrapped = async (...args) => {
    if (busy) throw new Error('A mission is already running.')
    busy = true
    try { return await fn(...args) } finally { busy = false }
  }
  wrapped.busy = () => busy
  return wrapped
}

module.exports = { singleFlight, suspensionText, answerOf, resumable, terminalLabel, RESUME, LEAVE }
