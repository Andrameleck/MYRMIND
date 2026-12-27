// The mission service as a process: the extension (whose own Node may be too old for the engine) and a terminal use the
// same door. One JSON request on standard input; events as JSON lines; the last line is the result.
//   {"op":"run","workspace":…,"mode":…,"objective":…,"accesses":[…],"test":…,"budget":…}     (or "mission" to take one up again)
//   {"op":"decide","workspace":…,"mission":…,"decision":{"action":"accept","task":…,"note":…}}
//   {"op":"list"|"show","workspace":…,"mission":…}
import { runMission, decide, describe, missions } from './mission.mjs'
import { storageAction } from './service.mjs'
import { operate } from './ops.mjs'
import { loadKeys } from './keys.mjs'
import { load as loadConfig, accessesOf } from './userconfig.mjs'
import * as conversations from './conversations.mjs'
import * as attachments from './attachments.mjs'
import { hold } from './activity.mjs'
import { locate } from './storage.mjs'

const say = value => process.stdout.write(`${JSON.stringify(value)}\n`)

/** What the person watching needs of an event: not the whole journal. */
function told(e) {
  if (e.type !== 'journal') return e
  const p = e.payload
  if (!['agent.created', 'task.proposed', 'task.leased', 'task.accepted', 'task.refused', 'task.blocked', 'task.unplaceable', 'task.quarantined', 'task.stalled', 'activation.started', 'activation.finished', 'message.sent', 'user.notified', 'mission.closed', 'directive.refused', 'decision.recorded', 'plan.noted', 'intent.chosen', 'agent.state', 'agent.profiled', 'batch.opened', 'batch.joined', 'population.evaluated', 'routing.decided'].includes(e.event)) return null
  return { type: 'journal', event: e.event, task: p.task ?? null, agent: p.agent ?? p.from ?? null, detail: p.action ?? p.role ?? p.title ?? p.reason ?? p.status ?? p.content ?? p.why ?? p.outcome ?? p.selected ?? p.key ?? p.state ?? p.resource ?? p.batch ?? null }
}

/** A mission, with what the person added to it: the conversation it follows, the files attached. The accesses come from the
 *  user's configuration unless the caller names them. */
async function run(request) {
  let declared = request.accesses
  if (!declared?.length) {
    const found = accessesOf(loadConfig() ?? { providers: [], models: [], permissions: 'project' })
    declared = found.accesses
    // Say why, when models are configured but none is offered: "no access declared" alone sends the person looking in the wrong place.
    if (!declared.length && found.skipped.length) throw new Error(`no access to a model is available; set aside: ${found.skipped.map(s => `${s.id} (${s.why})`).join('; ')}`)
  }
  // The model chosen by hand is tried first: a preference, not a fence (the routing policy decides what happens when it is used up).
  const accesses = request.preferred && declared.some(a => a.id === request.preferred) ? [declared.find(a => a.id === request.preferred), ...declared.filter(a => a.id !== request.preferred)] : declared
  const { workspace, conversation, attach } = request
  let objective = request.objective
  if (request.mission === undefined) {
    // A history that can not be read is found before anything is spent: the mission would not appear in it.
    conversations.list(workspace)
    if (conversation) objective = conversations.followUp(workspace, conversation, objective)
    if (attach?.length) objective = `${objective}${attachments.describe(attachments.resolveAll(workspace, attach))}`
  }
  const mission = request.mission ?? `m${Date.now().toString(36)}`
  const onEvent = e => { const t = told(e); if (t) say(t) }
  if (request.mission === undefined) say({ type: 'started', mission, conversation: conversations.record(workspace, { conversation, mission, title: request.objective }) })
  return runMission({ ...request, accesses, mission, objective, signal: abort.signal, onEvent })
}

let input = ''
for await (const chunk of process.stdin) {
  input += chunk
  if (input.includes('\n')) break
}
const abort = new AbortController()
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => abort.abort('stop'))
// SIGUSR2: a pause. The calls in flight are cancelled, the mission stays open.
process.on('SIGUSR2', () => abort.abort('pause'))
try {
  const request = JSON.parse(input)
  const { op, workspace } = request
  loadKeys()
  // Every request shares the data folder while it runs, except the three that need it alone and take it themselves (issue #45). The process ending lets it go.
  const data = workspace && op !== 'backups.delete' && !(op === 'storage' && ['move', 'adoptLegacy'].includes(request.action)) ? locate(workspace) : null
  if (data) hold(data.dir)
  const result = op === 'run' ? await run(request)
    : op === 'decide' ? decide(workspace, request.mission, request.decision)
      : op === 'show' ? describe(workspace, request.mission)
        : op === 'list' ? missions(workspace).map(r => ({ ...r }))
          : op === 'storage' ? storageAction(workspace, request.action ?? 'status', request.args)
            : await operate(op, request)
  say({ type: 'result', result })
} catch (error) {
  if (process.env.MYRMIND_DEBUG) console.error(/** @type {any} */ (error).stack)
  say({ type: 'error', message: String(/** @type {any} */ (error).message ?? error) })
  process.exitCode = 1
}
process.stdin.destroy()
