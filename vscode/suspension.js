// What the view says about a mission that the engine left open for inactivity (issue #67). Pure functions: no VS Code, no engine, no I/O.
// The engine already computes `suspended` (app/mission.mjs): the last suspension of an open mission, until an activation starts again. A pause is NOT recorded by the engine
// (the mission is left open, nothing is written), so it can not be told from a mission that stopped for another reason: this file never claims a pause.
const CAUSES = { inactivity: 'nothing happened for as long as the policy of the mission was ready to wait', interrupted: 'it was interrupted before any task started' }
const clip = (text, n) => { const t = String(text ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t }
// What the engine wrote is shown as data: a fence in it can neither close nor open the ```ask block that offers the action.
const plain = text => clip(text, 300).replace(/`/g, "'")

/** A probability between 0 and 1 as the person reads it; anything else is shown as it is, never converted. */
const percent = x => typeof x === 'number' && x >= 0 && x <= 1 ? `${(x * 100).toFixed(2)}%` : plain(x)

/** The words about a suspended mission. The action is NOT in the text: the message carries a structured action (`resumeAction`) that the page shows as a button. */
function suspensionText(s) {
  const cause = CAUSES[s?.cause] ?? (s?.cause ? `cause: ${plain(s.cause)}` : 'the engine left it open')
  const facts = [Number.isFinite(s?.epochs) ? `${s.epochs} step(s)` : null, Number.isFinite(s?.elapsedMs) ? `${Math.round(s.elapsedMs / 1000)} s` : null].filter(Boolean)
  return [`**Suspended** — not finished, not running, and it can be resumed with the same mission.`, `Why: ${cause}${s?.reason ? ` (${plain(s.reason)})` : ''}.${facts.length ? ` Reached: ${facts.join(', ')}.` : ''}${s?.residualRisk ? ` Residual risk: ${percent(s.residualRisk)}.` : ''}`,
    'Resuming rebuilds the local state from the journal and continues the same mission: it does not start a new mission or erase the conversation. It does not guarantee that an external operation (a command, a request already sent) is not repeated, and it does not restore a remote session that only the provider held.'].join('\n\n')
}

/** The structured action the page sends back: identifiers only, never the displayed (or translated) text. */
const resumeAction = (conversation, mission) => ({ type: 'resumeMission', conversation, mission })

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

/**
 * The resumption of a mission, decided from identifiers captured BEFORE any asynchronous read. One at a time (decided synchronously); the target is read again and must still be the mission asked for,
 * in the conversation asked for, still on screen, suspended, open and the latest of its conversation. A stale request is refused with a reason and is never redirected to another mission.
 * @param {{read: (conversation: string) => Promise<null|{mission: string, status?: string|null, suspended?: object|null}[]>, selected: () => string|null, busy: () => boolean, launch: (r: {mission: string, conversation: string}) => Promise<any>}} d
 */
function createResumer({ read, selected, busy, launch }) {
  let inFlight = false
  const resume = async function (action) {
    if (action?.type !== 'resumeMission' || typeof action.conversation !== 'string' || typeof action.mission !== 'string') return { refused: 'not a resume action' }
    if (inFlight || busy()) return { refused: 'busy' }
    inFlight = true
    try {
      const { conversation, mission } = action
      const missions = await read(conversation)
      if (!Array.isArray(missions)) return { refused: 'the missions could not be read completely' }   // a failed or partial read could make an older mission look like the latest: nothing is guessed
      if (selected() !== conversation) return { refused: 'the conversation on screen changed' }
      if (busy()) return { refused: 'busy' }
      if (resumable(missions, { running: false }) !== mission) return { refused: 'the mission can no longer be resumed' }
      return { launched: await launch({ mission, conversation }) }
    } finally { inFlight = false }
  }
  /** True from the moment a request is accepted (synchronously) until it has been launched or refused: the page is told the mission is busy during the whole preparation. */
  resume.busy = () => inFlight
  return resume
}

module.exports = { singleFlight, suspensionText, resumeAction, resumable, createResumer, terminalLabel }
