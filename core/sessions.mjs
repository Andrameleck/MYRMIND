// A cognitive session is a conversation kept by a provider, not an identity: it can be dropped, lost or moved to another
// resource, and what matters is rebuilt from tasks, results and the wiki (CORE p.3, TEAM p.21).
import { need, id, text } from './validate.mjs'

export const POLICIES = ['stateless', 'stateful', 'hybrid']
export const HYBRID = { window: 0.6, turns: 8 } // rebuild from a checkpoint beyond this share of the window, or this many turns

/** Pure choice: continue the last session, or start one, and why. */
export function choose({ policy = 'stateless', last, resource, window, canResume }) {
  const fresh = why => ({ resume: false, why })
  if (policy === 'stateless') return fresh('stateless')
  if (!canResume) return fresh('this access can not resume')
  if (!last) return fresh('first call')
  if (last.state !== 'open') return fresh(`last session ${last.state}`)
  if (last.resource !== resource) return fresh('other resource')
  if (policy === 'hybrid' && window && last.context >= HYBRID.window * window) return fresh('context full')
  if (policy === 'hybrid' && last.turns >= HYBRID.turns) return fresh('too many turns')
  return { resume: true, why: 'continued' }
}

export const lastSession = (db, mission, agent) => {
  const r = db.prepare('SELECT * FROM sessions WHERE mission = ? AND agent = ? ORDER BY seq DESC LIMIT 1').get(mission, agent)
  return r ? { id: String(r.id), resource: String(r.resource), turns: Number(r.turns), context: Number(r.context), state: String(r.state) } : null
}

/** What a new session is told about what happened before: ids and states from the engine, never a conversation. */
export function checkpoint(state, { agent, task }) {
  const mine = state.activations.filter(a => a.state !== 'running' && (a.agent === agent || (task && a.task === task)))
  const tasks = [...new Set(mine.map(a => a.task).filter(Boolean))].map(t => state.task(t))
  return { calls: mine.length, tasks: tasks.map(t => ({ task: t.id, state: t.state, revision: t.revision, artifact: t.result?.artifact ?? null, lastOutcome: mine.filter(a => a.task === t.id).at(-1)?.state })) }
}
export const checkpointText = c => c.calls ? `Where you stand:\n${c.tasks.map(t => `- ${t.task}: ${t.state}, revision ${t.revision}, last call ${t.lastOutcome}${t.artifact ? `, delivered ${t.artifact}` : ''}`).join('\n')}` : ''

export const sessionCommands = {
  'session.use'({ state, payload }) {
    need(state.activation(payload.activation), 'session: unknown activation')
    need(POLICIES.includes(payload.policy), 'session: unknown policy')
    return [{ type: 'session.used', version: 1, payload: { session: id(payload.session, 'session'), agent: text(payload.agent, 'agent'),
      resource: text(payload.resource, 'resource'), policy: payload.policy, resume: payload.resume === true, why: text(payload.why, 'why'),
      activation: payload.activation, checkpoint: payload.checkpoint ?? null } }]
  },
}
