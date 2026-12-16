// A plan is revised, never silently rewritten: retiring and reordering tasks carry a reason, criteria stay covered, the
// graph stays acyclic. Incidents (quarantine, no progress) are reopened only by the user, as a new revision.
import { need, text, list, number } from './validate.mjs'

const planner = (state, author) => need(author === 'user' || (state.mode === 'agent' && state.agent(author)?.role === 'chat') ||
  ((state.mode === 'subagents' || state.mode === 'squad') && state.agent(author)?.role === 'orchestrator'), 'plan: not yours to revise')
const known = (state, name) => { const t = state.task(name); need(t, `task: unknown: ${name}`); return t }
const open = (state, name) => { const t = known(state, name); need(t.state === 'ready' || t.state === 'blocked', `plan: a task ${t.state} is not revised`); return t }

/** The quarantine or stall that holds this task at its current revision, or null. */
export function incident(db, mission, task) {
  if (task.state !== 'waiting') return null
  const rows = db.prepare("SELECT type, payload FROM events WHERE mission = ? AND type IN ('task.quarantined', 'task.stalled') AND version = ? ORDER BY seq DESC").all(mission, task.revision)
  const found = rows.map(r => ({ type: String(r.type), payload: JSON.parse(String(r.payload)) })).find(r => r.payload.task === task.id)
  return found ?? null
}

export const planCommands = {
  'task.cancel'({ state, payload, author }) {
    planner(state, author)
    const task = open(state, payload.task)
    const others = state.tasks.filter(t => t.id !== task.id && t.state !== 'cancelled')
    need(!others.some(t => t.deps.includes(task.id)), 'plan: other tasks depend on it; reorder them first')
    for (const c of task.criteria) need(!state.criteria.find(k => k.id === c)?.required || others.some(t => t.criteria.includes(c)), `plan: criterion ${c} would be covered by no task`)
    return [{ type: 'task.cancelled', version: task.revision, payload: { task: task.id, reason: text(payload.reason, 'reason') } }]
  },

  'task.amend'({ state, payload, author }) {
    planner(state, author)
    const task = open(state, payload.task)
    const deps = payload.deps === undefined ? task.deps : [...new Set(list(payload.deps, 'deps'))]
    const after = (name, seen = new Set()) => name === task.id || (!seen.has(name) && !!seen.add(name) && known(state, name).deps.some(d => after(d, seen)))
    for (const d of deps) need(known(state, d).state !== 'cancelled' && !after(d), `plan: ${d} can not come before ${task.id}`)
    return [{ type: 'task.amended', version: task.revision, payload: {
      task: task.id, deps, difficulty: payload.difficulty === undefined ? task.difficulty : number(payload.difficulty, 'difficulty', 0),
      state: deps.every(d => state.task(d).state === 'done') ? 'ready' : 'blocked', reason: text(payload.reason, 'reason') } }]
  },

  /** After inspection or restoration: a new revision. Nothing of the faulty delivery is taken over. */
  'task.reopen'({ state, payload, author, db, mission }) {
    need(author === 'user', 'reopen: only the user decides, after inspection')
    const task = known(state, payload.task)
    const held = incident(db, mission, task)
    need(held, 'reopen: no quarantine or stall holds this task')
    need(!state.inFlight().some(a => a.task === task.id), 'reopen: a call on it has not ended')
    need(['restored', 'arbitrated'].includes(payload.resolution), 'reopen: restored or arbitrated')
    const evidence = list(payload.evidence, 'evidence')
    need(evidence.length > 0, 'reopen: say what was inspected')
    return [{ type: 'task.reopened', version: task.revision, payload: { task: task.id, revision: task.revision + 1, incident: held.type,
      activation: held.payload.activation ?? null, resolution: payload.resolution, evidence, note: text(payload.note, 'note') } }]
  },

  /** The user answers a task that waits for a precision. */
  'task.answer'({ state, payload, author, db, mission, seq, now }) {
    need(author === 'user', 'answer: from the user')
    const task = known(state, payload.task)
    need(task.state === 'waiting' && !incident(db, mission, task), 'answer: this task waits for no precision')
    const asker = db.prepare("SELECT sender, thread FROM messages WHERE mission = ? AND task = ? AND intent = 'REQUEST' ORDER BY seq DESC LIMIT 1").get(mission, task.id)
    need(asker, 'answer: nothing was asked')
    return [
      { type: 'message.sent', version: 1, payload: { message: `message-${seq + 1}`, thread: String(asker.thread), from: 'user', to: String(asker.sender), intent: 'INFORM',
        content: text(payload.content, 'content').slice(0, 600), evidence: [], replyExpected: false, expires: now + 600000, task: task.id } },
      { type: 'task.ready', version: task.revision, payload: { task: task.id } },
    ]
  },

  /** A decision about the plan that changes no state by itself, kept to explain a run. */
  'plan.note'({ state, payload, author }) {
    planner(state, author)
    return [{ type: 'plan.noted', version: 1, payload: { kind: text(payload.kind, 'kind'), task: payload.task ?? null, reason: text(payload.reason, 'reason') } }]
  },
}
