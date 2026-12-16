// Delegation: a batch freezes what its sub-agents can know; only the parent publishes, at the join.
import { need, id, list } from './validate.mjs'
import { allClaims } from './knowledge.mjs'

const parent = ctx => ctx.author === 'engine' || ctx.state.agent(ctx.author)?.role === 'orchestrator'

export const batchCommands = {
  'batch.open'(ctx) {
    const { state, payload, db } = ctx
    need(state.mode === 'subagents', 'batch: only delegation works in batches')
    need(parent(ctx), 'batch: only the orchestrator opens one')
    const name = id(payload.batch, 'batch')
    need(!state.batches.some(b => b.id === name), `batch: already exists: ${name}`)
    const tasks = [...new Set(list(payload.tasks, 'tasks'))]
    need(tasks.length > 0, 'batch: at least one task')
    for (const t of tasks) {
      need(state.task(t)?.state === 'ready', `batch: task not ready: ${t}`)
      need(!state.batches.some(b => b.state === 'open' && b.tasks.includes(t)), `batch: task already in a batch: ${t}`)
    }
    // What holds now: supported and validated knowledge, documented failures, open contradictions.
    const snapshot = allClaims(db).filter(c => !c.batch && c.scope !== 'agent' && (c.scope !== 'mission' || c.mission === ctx.mission) &&
      ['supported', 'validated', 'disputed'].includes(c.status))
    return [{ type: 'batch.opened', version: 1, payload: { batch: name, tasks, snapshot } }]
  },

  'batch.join'(ctx) {
    const { state, payload, db } = ctx
    need(parent(ctx), 'batch: only the orchestrator integrates')
    const batch = state.batches.find(b => b.id === payload.batch)
    need(batch?.state === 'open', 'batch: not open')
    need(batch.tasks.every(t => ['done', 'failed', 'cancelled'].includes(state.task(t).state)), 'batch: its tasks are not over')
    need(!state.inFlight().some(a => batch.tasks.includes(a.task)), 'batch: calls have not ended')
    const pending = allClaims(db).filter(c => c.batch === batch.id && c.mission === ctx.mission)
    const reject = new Set(list(payload.reject, 'reject'))
    for (const name of reject) need(pending.some(c => c.id === name), `batch: not one of its additions: ${name}`)
    return [
      ...pending.flatMap(c => [
        ...(reject.has(c.id) ? [{ type: 'claim.rejected', version: c.revision, payload: { claim: c.id, method: 'integration', reviewer: ctx.author } }] : []),
        { type: 'claim.published', version: c.revision, payload: { claim: c.id } },
      ]),
      { type: 'batch.joined', version: 1, payload: { batch: batch.id } },
    ]
  },
}
