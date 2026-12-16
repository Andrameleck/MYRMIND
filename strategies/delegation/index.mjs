// Delegation (D p.4-13): one parent decomposes, mandates, integrates and checks; sub-agents work alone, in batches, and
// talk only to it. The parent does a task itself when there is nothing to gain by handing it over.
import { ledger } from '../../core/resources.mjs'
import { failures } from '../../core/tasks.mjs'
import { incident } from '../../core/plan.mjs'
import { MODEL_KINDS } from '../../core/state.mjs'
import { assign, compatible, create, free, ready, toVerify, modelFor } from '../assign.mjs'

export const MAX_WORKERS = 4

/** Requests of sub-agents about a blocked task that the parent has not answered. */
const asked = (view, db) => db.prepare("SELECT * FROM messages m WHERE mission = ? AND recipient = 'orch' AND intent = 'REQUEST' AND NOT EXISTS (SELECT 1 FROM messages r WHERE r.mission = m.mission AND r.thread = m.thread AND r.intent = 'INFORM') ORDER BY seq").all(view.mission)

export const delegation = params => ({
  proposer: () => 'orch',
  propose(view, { db }) {
    if (!view.agents.length) return { commands: [create('engine', 'orch', 'orchestrator')] }
    const commands = []
    const organise = (type, payload) => commands.push({ type, author: 'orch', payload })
    const open = view.batches.find(b => b.state === 'open')
    const idle = !view.modelCalls().some(a => a.agent === 'orch')
    const over = t => ['done', 'failed', 'cancelled'].includes(t.state) || !!incident(db, view.mission, t)

    // A blocked sub-agent asks its parent, and only its parent answers.
    const questions = asked(view, db)
    if (questions.length && idle) {
      return { commands, activations: [{ agent: 'orch', task: String(questions[0].task), action: 'reply', thread: String(questions[0].thread), model: params.model, estimate: params.estimate }] }
    }
    // Planning is an organisational call, at the same price as in the other modes, once per batch.
    if (open && idle && view.activations.filter(a => a.action === 'organize').length < view.batches.length) {
      const model = modelFor(view, undefined, params)
      if (model) return { commands, activations: [{ agent: 'orch', action: 'organize', model, estimate: params.estimate }] }
    }

    if (open && open.tasks.every(t => over(view.task(t))) && !view.inFlight().some(a => open.tasks.includes(a.task) || a.action === 'integrate')) {
      const delivered = open.tasks.map(t => view.task(t)).filter(t => t.state === 'done' && t.writeSet.length)
      const run = view.activations.find(a => a.action === 'integrate' && a.follow?.batch === open.id && a.state === 'ok')
      if (delivered.length > 1 && !run) return { commands, activations: [{ agent: 'engine', action: 'integrate', kind: 'deterministic', batch: open.id }] }
      if (run?.verdict === 'fail' && delivered.length > 1) {
        const fix = `fix-${open.id}`
        if (!view.task(fix)) organise('task.propose', { task: fix, title: `correct the integration of ${open.id}`, deps: [], criteria: [...new Set(delivered.flatMap(t => t.criteria))],
          writeSet: [...new Set(delivered.flatMap(t => t.writeSet))], domain: delivered[0].domain, critical: delivered.some(t => t.critical) })
        organise('batch.join', { batch: open.id, execution: run.id, fix })
      } else organise('batch.join', { batch: open.id, execution: run?.id })
    }

    // Nothing to run side by side and nothing that needs another pair of eyes: the parent does it (D p.6).
    const waiting = ready(view).filter(t => MODEL_KINDS.includes(t.kind))
    const alone = !open && waiting.length === 1 && !waiting[0].critical && !waiting[0].peerReview && view.params.delegation?.direct !== false
      && !view.tasks.some(t => ['leased', 'running'].includes(t.state))
    if (alone && idle) {
      organise('plan.note', { kind: 'direct', task: waiting[0].id, reason: 'one task, nothing to run beside it' })
      return { commands, activations: assign(view, { workers: [], worker: t => t.id === waiting[0].id ? view.agent('orch') : undefined, reviewer: () => view.agent('orch'), params }) }
    }

    if (!open && !alone && ready(view).length) organise('batch.open', { batch: `batch-${view.batches.length + 1}`, tasks: ready(view).map(t => t.id) })

    // Sub-agents: as many as there is independent work, within the ceiling, the slots and the money (D p.8).
    const { spent, reserved, limit } = ledger(view)
    const inBatch = open ? ready(view).filter(t => open.tasks.includes(t.id) && MODEL_KINDS.includes(t.kind)) : []
    const wanted = Math.min(MAX_WORKERS, view.budget.maxConcurrent, compatible(inBatch).length, Math.max(0, Math.floor((limit - spent - reserved) / params.estimate)))
    const workers = view.agents.filter(a => a.role === 'worker' && a.state !== 'archived')
    for (let i = 0, n = view.agents.filter(a => a.role === 'worker').length; i < wanted - workers.length; i++) commands.push(create('orch', `sub-${n + i + 1}`, 'worker', 'orch'))

    // Mandates: one task each; a sub-agent that used up its tries is retired and the task goes to another resource.
    const idleWorkers = free(view, ['worker']).filter(a => !view.tasks.some(t => t.lease?.agent === a.id))
    const given = new Map()
    for (const task of compatible(inBatch)) {
      const holder = idleWorkers.find(a => !given.has(a.id) && a.profile?.mandate?.task === task.id)
      if (holder && failures(view, db, view.mission, holder.id, task.id) >= holder.profile.mandate.maxAttempts) {
        organise('agent.archive', { agent: holder.id })
        continue
      }
      const worker = holder ?? idleWorkers.find(a => !given.has(a.id) && (!a.profile?.mandate || over(view.task(a.profile.mandate.task)) || view.task(a.profile.mandate.task).state === 'ready' && !inBatch.some(t => t.id === a.profile.mandate.task)))
      if (!worker) continue
      given.set(worker.id, task.id)
      if (holder) continue
      const failed = view.activations.filter(a => a.task === task.id && a.model && a.action !== 'verify' && a.state !== 'running')
      organise('mandate.set', { agent: worker.id, task: task.id, scope: task.writeSet, avoid: task.revision > 2 && failed.length ? [failed.at(-1).model] : [] })
    }
    if (!open && !commands.length && !ready(view).length && !toVerify(view).length) {
      for (const a of idleWorkers) if (view.tasks.every(over)) organise('agent.archive', { agent: a.id })
    }

    const activations = assign(view, {
      workers: [], params,
      worker: task => idleWorkers.find(a => given.get(a.id) === task.id && a.profile?.mandate?.task === task.id),
      // The parent checks what its sub-agents deliver.
      reviewer: (_, taken) => idle && !taken.has('orch') ? view.agent('orch') : undefined,
    })
    return { commands, activations }
  },
})
