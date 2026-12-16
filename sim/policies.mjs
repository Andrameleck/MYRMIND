// Minimal policies for the four modes: just enough to run each one within its structural rules. They are NOT the
// strategies of phases 4 ter, 5 and 6, and differences between them do not rank the organisations.

const WORKERS = 4

import { route } from '../core/router.mjs'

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
    if (agent && ['cognitive', 'hybrid'].includes(task.kind)) request(agent, task, task.revision > 1 ? 'repair' : 'produce')
    else if (!['cognitive', 'hybrid', 'human'].includes(task.kind)) activations.push({ agent: 'engine', task: task.id, action: 'produce', kind: task.kind })
  }
  // Model slots limit model calls only.
  let slots = Math.max(0, view.budget.maxConcurrent - view.modelCalls().length)
  return activations.filter(a => a.kind || slots-- > 0)
}

const size = view => Math.min(WORKERS, ready(view).length + toVerify(view).length)

export const POLICIES = {
  agent: params => ({
    propose(view) {
      if (!view.agents.length) return { commands: [create('engine', 'solo', 'chat')] }
      const agents = free(view, ['chat'])
      // Solo recruits no one: a task that needs a review by another agent stays in review.
      let calls = 0
      return { activations: assign(view, agents, task => task.peerReview ? undefined : agents[0], params).filter(a => a.kind || calls++ < 1) }
    },
  }),

  subagents: params => ({
    propose(view) {
      if (!view.agents.length) return { commands: [create('engine', 'orch', 'orchestrator')] }
      const workers = view.agents.filter(a => a.role === 'worker')
      const commands = []
      const open = view.batches.find(b => b.state === 'open')
      // One batch at a time: freeze the ready tasks, integrate them all, then open the next.
      if (!open && ready(view).length) commands.push({ type: 'batch.open', author: 'orch', payload: { batch: `batch-${view.batches.length + 1}`, tasks: ready(view).map(t => t.id) } })
      if (open && open.tasks.every(t => ['done', 'failed'].includes(view.task(t).state)) && !view.inFlight().length) commands.push({ type: 'batch.join', author: 'orch', payload: { batch: open.id } })
      for (let i = workers.length; i < size(view); i++) commands.push(create('orch', `sub-${i + 1}`, 'worker', 'orch'))
      const idle = free(view, ['worker'])
      // The parent checks what its sub-agents deliver. Tasks outside the batch wait for the next one.
      const inBatch = { ...view, tasks: view.tasks.filter(t => t.state !== 'ready' || open?.tasks.includes(t.id)) }
      return { commands, activations: assign(inBatch, idle, (_, taken) => free(view, ['orchestrator']).find(a => !taken.has(a.id)), params) }
    },
  }),

  squad: params => ({
    propose(view) {
      if (!view.agents.length) return { commands: [create('engine', 'orch', 'orchestrator')] }
      const members = view.agents.filter(a => a.role === 'member')
      const commands = []
      const wanted = Math.min(WORKERS, Math.max(2, size(view)))
      for (let i = members.length; i < wanted; i++) commands.push(create('orch', `member-${i + 1}`, 'member', 'orch'))
      const idle = free(view, ['member'])
      return { commands, activations: assign(view, idle, (task, taken) => idle.find(a => a.id !== task.producer && !taken.has(a.id)), params) }
    },
  }),

  hive: params => ({
    propose(view) {
      const peers = view.agents
      // Starts at one; grows with the open work, and to two when a task needs another pair of eyes.
      const need = toVerify(view).some(t => t.critical || t.peerReview) ? 2 : 1
      const wanted = peers.length ? Math.max(need, size(view)) : 1
      const commands = []
      for (let i = peers.length; i < wanted; i++) commands.push(create('engine', `peer-${i + 1}`, 'peer'))
      const idle = free(view, ['peer'])
      const reviewer = (task, taken) => idle.find(a => a.id !== task.producer && !taken.has(a.id)) ??
        (!task.critical && !task.peerReview ? idle.find(a => !taken.has(a.id)) : undefined)
      return { commands, activations: assign(view, idle, reviewer, params) }
    },
  }),
}
