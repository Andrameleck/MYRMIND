// The mission service as a process: the extension (whose own Node may be too old for the engine) and a terminal use the
// same door. One JSON request on standard input; events as JSON lines; the last line is the result.
//   {"op":"run","workspace":…,"mode":…,"objective":…,"accesses":[…],"test":…,"budget":…}     (or "mission" to take one up again)
//   {"op":"decide","workspace":…,"mission":…,"decision":{"action":"accept","task":…,"note":…}}
//   {"op":"list"|"show","workspace":…,"mission":…}
import { runMission, decide, describe, missions } from './mission.mjs'

const say = value => process.stdout.write(`${JSON.stringify(value)}\n`)

/** What the person watching needs of an event: not the whole journal. */
function told(e) {
  if (e.type !== 'journal') return e
  const p = e.payload
  if (!['agent.created', 'task.proposed', 'task.leased', 'task.accepted', 'task.refused', 'task.blocked', 'task.quarantined', 'task.stalled', 'activation.started', 'message.sent', 'user.notified', 'mission.closed'].includes(e.event)) return null
  return { type: 'journal', event: e.event, task: p.task ?? null, agent: p.agent ?? p.from ?? null, detail: p.action ?? p.role ?? p.title ?? p.reason ?? p.status ?? p.content ?? p.why ?? null }
}

let input = ''
for await (const chunk of process.stdin) {
  input += chunk
  if (input.includes('\n')) break
}
const abort = new AbortController()
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => abort.abort())
try {
  const request = JSON.parse(input)
  const { op, workspace } = request
  const result = op === 'run' ? await runMission({ ...request, signal: abort.signal, onEvent: e => { const t = told(e); if (t) say(t) } })
    : op === 'decide' ? decide(workspace, request.mission, request.decision)
      : op === 'show' ? describe(workspace, request.mission)
        : op === 'list' ? missions(workspace).map(r => ({ ...r }))
          : null
  if (result === null && op !== 'show') throw new Error(`unknown request: ${op}`)
  say({ type: 'result', result })
} catch (error) {
  say({ type: 'error', message: String(/** @type {any} */ (error).message ?? error) })
  process.exitCode = 1
}
process.stdin.destroy()
