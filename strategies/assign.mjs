// What any organiser does with a set of idle agents: checks first, then ready tasks. Shared by solo and delegation.
import { route } from '../core/router.mjs'
import { MODEL_KINDS } from '../core/state.mjs'
import { overlap } from '../core/tasks.mjs'

export const ready = view => view.tasks.filter(t => t.state === 'ready')
export const toVerify = view => view.tasks.filter(t => t.state === 'review' && !view.inFlight().some(a => a.task === t.id))
export const free = (view, roles) => view.agents.filter(a => roles.includes(a.role) && a.state !== 'archived' && !view.inFlight().some(x => x.agent === a.id))
export const create = (author, agent, role, parent) => ({ type: 'agent.create', author, payload: { agent, role, parent } })
export const byTool = task => task.requirements.verifiability === 'test' && !task.peerReview
/** The model a strategy names; the router has the last word when the mission declares resources. */
export const modelFor = (view, task, params) => view.params.resources ? route(task?.requirements ?? {}, view.params.resources, view.params.constraints).resource : params.model

/** Ready tasks that may run side by side: their files do not cross. */
export function compatible(tasks) {
  const chosen = []
  for (const t of tasks) if (!chosen.some(o => overlap(o.writeSet, t.writeSet))) chosen.push(t)
  return chosen
}

/** `reviewer` picks who checks a task; `worker` who does it. @param {any} view @param {{workers: any[], reviewer: Function, params: any, worker?: Function}} how */
export function assign(view, { workers, reviewer, params, worker }) {
  const activations = []
  const taken = new Set()
  const request = (agent, task, action) => {
    taken.add(agent.id)
    // A deterministic task or check is run by the engine: no agent, no model.
    if (action === 'verify' && byTool(task)) return activations.push({ agent: 'engine', task: task.id, action, kind: 'deterministic' })
    const model = modelFor(view, task, params)
    if (model) activations.push({ agent: agent.id, task: task.id, action, model, estimate: params.estimate })
  }
  for (const task of toVerify(view)) {
    const agent = byTool(task) ? { id: 'engine' } : reviewer(task, taken)
    if (agent) request(agent, task, 'verify')
  }
  for (const task of ready(view)) {
    if (!MODEL_KINDS.includes(task.kind)) {
      if (task.kind !== 'human') activations.push({ agent: 'engine', task: task.id, action: 'produce', kind: task.kind })
      continue
    }
    const agent = worker ? worker(task, taken) : workers.find(a => !taken.has(a.id))
    if (agent) request(agent, task, task.revision > 1 ? 'repair' : task.requirements.need === 'explore' ? 'explore' : 'produce')
  }
  // Model slots limit model calls only.
  let slots = Math.max(0, view.budget.maxConcurrent - view.modelCalls().length)
  return activations.filter(a => a.kind || slots-- > 0)
}
