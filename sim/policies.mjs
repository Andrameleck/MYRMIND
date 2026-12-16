// The four modes in the simulator. Solo and delegation are minimal policies (their strategies are phase 4 ter); team
// and hive are the strategies of phases 6 and 5. Differences between them do not rank the organisations.

const WORKERS = 4

import { route } from '../core/router.mjs'
import { hive } from '../strategies/hive/index.mjs'
import { team } from '../strategies/team/index.mjs'

const ready = view => view.tasks.filter(t => t.state === 'ready')
const toVerify = view => view.tasks.filter(t => t.state === 'review' && !view.inFlight().some(a => a.task === t.id))
const free = (view, roles) => view.agents.filter(a => roles.includes(a.role) && !view.inFlight().some(x => x.agent === a.id))
const create = (author, agent, role, parent) => ({ type: 'agent.create', author, payload: { agent, role, parent } })

/** Reviews first, then ready tasks; `reviewer` picks who may check a task. */
function assign(view, workers, reviewer, params) {
  const activations = []
  const taken = new Set()
  const request = (agent, task, action) => {
    taken.add(agent.id)
    // A deterministic task or check is run by the engine: no agent, no model.
    const test = action === 'verify' && task.requirements.verifiability === 'test' && !task.peerReview
    if (test) return activations.push({ agent: 'engine', task: task.id, action, kind: 'deterministic' })
    const routing = route(task.requirements, view.params.resources ?? [], view.params.constraints)
    const model = view.params.resources ? routing.resource : params.model
    if (model) activations.push({ agent: agent.id, task: task.id, action, model, estimate: params.estimate })
  }
  for (const task of toVerify(view)) {
    const agent = task.requirements.verifiability === 'test' && !task.peerReview ? { id: 'engine' } : reviewer(task, taken)
    if (agent) request(agent, task, 'verify')
  }
  for (const task of ready(view)) {
    const agent = workers.find(a => !taken.has(a.id))
    if (agent && ['cognitive', 'hybrid'].includes(task.kind)) request(agent, task, task.revision > 1 ? 'repair' : task.requirements.need === 'explore' ? 'explore' : 'produce')
    else if (!['cognitive', 'hybrid', 'human'].includes(task.kind)) activations.push({ agent: 'engine', task: task.id, action: 'produce', kind: task.kind })
  }
  // Model slots limit model calls only.
  let slots = Math.max(0, view.budget.maxConcurrent - view.modelCalls().length)
  return activations.filter(a => a.kind || slots-- > 0)
}

/** Requests about a blocked task that no one has answered. */
const blocked = (view, engine) => engine.db.prepare("SELECT * FROM messages m WHERE mission = ? AND intent = 'REQUEST' AND thread LIKE 'blocked-%' AND NOT EXISTS (SELECT 1 FROM messages r WHERE r.mission = m.mission AND r.thread = m.thread AND r.intent = 'INFORM') ORDER BY seq").all(view.mission)

const size = view => Math.min(WORKERS, ready(view).length + toVerify(view).length)

export const POLICIES = {
  agent: params => ({
    proposer: () => 'solo',
    propose(view) {
      if (!view.agents.length) return { commands: [create('engine', 'solo', 'chat')] }
      const agents = free(view, ['chat'])
      // Solo recruits no one: a task that needs a review by another agent stays in review.
      let calls = 0
      return { activations: assign(view, agents, task => task.peerReview ? undefined : agents[0], params).filter(a => a.kind || calls++ < 1) }
    },
  }),

  subagents: params => ({
    proposer: () => 'orch',
    propose(view, engine) {
      if (!view.agents.length) return { commands: [create('engine', 'orch', 'orchestrator')] }
      const workers = view.agents.filter(a => a.role === 'worker')
      const commands = []
      const open = view.batches.find(b => b.state === 'open')
      // One batch at a time: freeze the ready tasks, integrate them all, then open the next.
      // The parent's planning is an organisational call too, at the same price as the team's.
      const planned = view.activations.filter(a => a.agent === 'orch').length
      // A blocked sub-agent asks its parent, and only its parent answers.
      const asked = blocked(view, engine).filter(m => m.to === 'orch')
      if (asked.length && !view.modelCalls().some(a => a.agent === 'orch')) {
        return { commands, activations: [{ agent: 'orch', task: String(asked[0].task), action: 'reply', thread: String(asked[0].thread), model: params.model, estimate: params.estimate }] }
      }
      if (open && planned < view.batches.length && !view.modelCalls().some(a => a.agent === 'orch')) {
        // The organiser is a model call like any other: it goes through the router.
        const model = view.params.resources ? route({}, view.params.resources, view.params.constraints).resource : params.model
        if (model) return { commands, activations: [{ agent: 'orch', action: 'organize', model, estimate: params.estimate }] }
      }
      if (!open && ready(view).length) commands.push({ type: 'batch.open', author: 'orch', payload: { batch: `batch-${view.batches.length + 1}`, tasks: ready(view).map(t => t.id) } })
      if (open && open.tasks.every(t => ['done', 'failed'].includes(view.task(t).state)) && !view.inFlight().length) commands.push({ type: 'batch.join', author: 'orch', payload: { batch: open.id } })
      for (let i = workers.length; i < size(view); i++) commands.push(create('orch', `sub-${i + 1}`, 'worker', 'orch'))
      const idle = free(view, ['worker'])
      // The parent checks what its sub-agents deliver. Tasks outside the batch wait for the next one.
      const inBatch = { ...view, tasks: view.tasks.filter(t => t.state !== 'ready' || open?.tasks.includes(t.id)) }
      return { commands, activations: assign(inBatch, idle, (_, taken) => free(view, ['orchestrator']).find(a => !taken.has(a.id)), params) }
    },
  }),

  squad: team,

  hive,
}
