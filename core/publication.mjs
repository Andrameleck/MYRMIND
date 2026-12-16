// The observed changes of a call against what its task and its holder's mandate allow. Out of bounds: the task is
// quarantined with its files held, and the user is told. This detects; only a sandbox prevents.
import { touched } from './perimeter.mjs'
import { inScope } from './competency.mjs'
import { need, list } from './validate.mjs'

export const perimeterCommands = {
  'changes.record'({ state, payload }) {
    const a = state.activation(payload.activation)
    need(a && a.task, 'changes: unknown activation')
    need(!a.changes, 'changes: already recorded')
    const c = payload.changes ?? {}
    const changes = { created: list(c.created, 'created'), modified: list(c.modified, 'modified'), deleted: list(c.deleted, 'deleted'),
      moved: (c.moved ?? []).map(m => list(m, 'moved')) }
    const task = state.task(a.task)
    const mandate = state.agent(a.agent)?.profile?.mandate?.scope
    // A check changes nothing: whatever it wrote is out of bounds.
    const allowed = a.action === 'verify' || a.action === 'reply' || a.action === 'discuss' ? [] : task.writeSet
    const outside = touched(changes).filter(p => !inScope([p], allowed) || (mandate && !inScope([p], mandate)))
    /** @type {import('./validate.mjs').Change[]} */
    const out = [{ type: 'changes.recorded', version: task.revision, payload: { activation: a.id, changes, outside } }]
    if (outside.length) {
      out.push({ type: 'task.quarantined', version: task.revision, payload: { task: task.id, activation: a.id, outside } })
      out.push({ type: 'user.notified', version: task.revision, payload: { task: task.id, reason: `Files changed outside the allowed perimeter: ${outside.join(', ')}` } })
    }
    return out
  },
}
