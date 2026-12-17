// Delegation: a batch freezes what its sub-agents can know; only the parent publishes, at the join.
import { need, id, list } from './validate.mjs'
import { allClaims } from './knowledge.mjs'
import { incident } from './plan.mjs'
import { overlap } from './tasks.mjs'
import { inScope } from './competency.mjs'

/** What a join must hold: no two deliveries on the same files, none made on a base another delivery has since changed, each
 *  inside its own files. Returns the deliveries and the problems, in words. */
export function joinCheck(state, batch) {
  const delivered = batch.tasks.map(t => state.task(t)).filter(t => t.state === 'done' && t.writeSet.length)
  const problems = []
  for (const [i, a] of delivered.entries()) for (const b of delivered.slice(i + 1)) if (overlap(a.writeSet, b.writeSet)) problems.push(`conflict: ${a.id} and ${b.id} write the same files`)
  for (const t of delivered) {
    if (t.overtaken) problems.push(`base: ${t.id} was made before ${t.overtaken} changed its files`)
    for (const art of t.result?.artifacts ?? []) if (!/^(report|outside):/.test(String(art)) && !inScope([String(art).split('@')[0]], t.writeSet)) problems.push(`scope: ${t.id} delivered ${String(art).split('@')[0]} outside its files`)
  }
  return { delivered, problems }
}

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
    // A quarantined or stalled task waits for the user: the rest of the batch is not held back by it.
    need(batch.tasks.every(t => ['done', 'failed', 'cancelled'].includes(state.task(t).state) || incident(db, ctx.mission, state.task(t))), 'batch: its tasks are not over')
    // Two local successes do not make an integration: several deliveries with files are checked together.
    const { delivered, problems } = joinCheck(state, batch)
    if (problems.length) {
      const fix = state.task(payload.fix)
      need(fix && fix.state !== 'done' && delivered.every(t => t.criteria.every(c => fix.criteria.includes(c))), `batch: ${problems.join('; ')} — a correction task covering the criteria is needed`)
    }
    if (delivered.length > 1) {
      const run = state.activation(payload.execution)
      need(run && run.action === 'integrate' && run.follow?.batch === batch.id && run.state === 'ok' && run.verdict, 'batch: no finished integration check')
      if (run.verdict === 'fail') {
        const fix = state.task(payload.fix)
        need(fix && fix.state !== 'done' && delivered.every(t => t.criteria.every(c => fix.criteria.includes(c))), 'batch: a failed integration needs a correction task covering its criteria')
      }
    }
    need(!state.inFlight().some(a => batch.tasks.includes(a.task)), 'batch: calls have not ended')
    const pending = allClaims(db).filter(c => c.batch === batch.id && c.mission === ctx.mission)
    const reject = new Set(list(payload.reject, 'reject'))
    for (const name of reject) need(pending.some(c => c.id === name), `batch: not one of its additions: ${name}`)
    return [
      ...pending.flatMap(c => [
        ...(reject.has(c.id) ? [{ type: 'claim.rejected', version: c.revision, payload: { claim: c.id, method: 'integration', reviewer: ctx.author } }] : []),
        { type: 'claim.published', version: c.revision, payload: { claim: c.id } },
      ]),
      { type: 'batch.joined', version: 1, payload: { batch: batch.id, checks: { delivered: delivered.map(t => t.id), problems, integration: payload.execution ?? null } } },
    ]
  },
}
