// Task state machine: dependencies, write sets, leases with fencing tokens, proofs.
import { HELD } from './state.mjs'
import { Reject, need, id, text, list, int, number } from './validate.mjs'

export const LEASE_MS = 120000
const MAX_ATTEMPTS = 3

/** A path inside the repository, or a directory ending with "/". */
export function path(value) {
  const p = text(value, 'path')
  need(!p.startsWith('/') && !p.includes('\\') && !/^[A-Za-z]:/.test(p) && p.split('/').every((s, i, all) => s !== '.' && s !== '..' && (s !== '' || i === all.length - 1)),
    `path: not a relative path inside the repository: ${p}`)
  return p
}
export const overlap = (a, b) => a.some(x => b.some(y => x === y || (x.endsWith('/') && y.startsWith(x)) || (y.endsWith('/') && x.startsWith(y))))

const knownTask = (state, name) => {
  const task = state.task(name)
  need(task, `task: unknown: ${name}`)
  return task
}

/** The state a task falls back to when its holder leaves. */
function release(task, counts) {
  const attempts = task.attempts + (counts ? 1 : 0)
  return { type: 'task.released', payload: { task: task.id, attempts, state: attempts >= task.maxAttempts ? 'failed' : 'ready' }, version: task.revision }
}

export const taskCommands = {
  'task.propose'({ state, payload }) {
    const name = id(payload.task, 'task')
    need(!state.task(name), `task: already exists: ${name}`)
    const deps = [...new Set(list(payload.deps, 'deps'))]
    for (const d of deps) need(state.task(d), `task: unknown dependency: ${d}`) // existing only: the graph stays acyclic
    const criteria = list(payload.criteria, 'criteria')
    for (const c of criteria) need(state.criteria.some(k => k.id === c), `task: unknown criterion: ${c}`)
    const ready = deps.every(d => state.task(d).state === 'done')
    return [{ type: 'task.proposed', version: 1, payload: {
      task: name, deps, criteria, state: ready ? 'ready' : 'blocked',
      writeSet: list(payload.writeSet, 'writeSet').map(path), readSet: list(payload.readSet, 'readSet').map(path),
      critical: payload.critical === true, peerReview: payload.peerReview === true,
      difficulty: number(payload.difficulty ?? 1, 'difficulty', 0), domain: text(payload.domain ?? 'general', 'domain'),
      maxAttempts: int(payload.maxAttempts ?? MAX_ATTEMPTS, 'maxAttempts', 1),
    } }]
  },

  'task.lease'({ state, payload, now }) {
    const task = knownTask(state, payload.task)
    need(state.agent(payload.agent), `agent: unknown: ${payload.agent}`)
    need(task.state === 'ready', `task: not ready (${task.state})`)
    const flying = state.inFlight()
    need(!flying.some(a => a.task === task.id), 'task: an activation on it has not ended; reconcile it first')
    const busy = state.tasks.filter(t => t.id !== task.id && (HELD.includes(t.state) || flying.some(a => a.task === t.id && a.action !== 'verify')))
    const clash = busy.find(t => overlap(t.writeSet, task.writeSet))
    need(!clash, `files: write set overlaps task ${clash?.id}`)
    return [{ type: 'task.leased', version: task.revision, payload: { task: task.id, agent: payload.agent, expires: now + LEASE_MS } }]
  },

  'lease.renew'({ state, payload, now }) {
    const task = knownTask(state, payload.task)
    need(task.lease && task.lease.token === payload.token, 'lease: stale token')
    need(task.lease.expires > now, 'lease: expired')
    return [{ type: 'lease.renewed', version: task.revision, payload: { task: task.id, expires: now + LEASE_MS } }]
  },

  'lease.sweep'({ state, now }) {
    const out = []
    for (const task of state.tasks) {
      if (!task.lease || task.lease.expires > now) continue
      // The process may still be alive: its slot stays taken until its end is established.
      for (const a of state.inFlight()) if (a.task === task.id && a.state === 'running') out.push({ type: 'activation.lost', version: task.revision, payload: { activation: a.id, reason: 'lease expired' } })
      out.push(release(task, true))
    }
    return out
  },

  'task.release'({ state, payload }) {
    const task = knownTask(state, payload.task)
    need(task.lease && task.lease.token === payload.token, 'lease: stale token')
    return [release(task, false)]
  },

  'task.block'({ state, payload, author }) {
    const task = knownTask(state, payload.task)
    need(task.lease && task.lease.agent === author && task.lease.token === payload.token, 'lease: stale token')
    return [{ type: 'task.blocked', version: task.revision, payload: { task: task.id, reason: text(payload.reason, 'reason') } }]
  },

  'task.unblock'({ state, payload }) {
    const task = knownTask(state, payload.task)
    need(task.state === 'waiting', `task: not waiting (${task.state})`)
    return [{ type: 'task.ready', version: task.revision, payload: { task: task.id } }]
  },

  'task.deliver'({ state, payload, author, now }) {
    const task = knownTask(state, payload.task)
    need(task.lease && task.lease.agent === author, 'lease: not held by the author')
    need(task.lease.token === payload.token, 'lease: stale token')
    need(task.lease.expires > now, 'lease: expired')
    need(task.revision === payload.revision, `task: revision ${task.revision} expected, got ${payload.revision}`)
    need(task.state === 'running' || task.state === 'leased', `task: can not deliver from ${task.state}`)
    /** @type {import('./validate.mjs').Change[]} */
    const out = [{ type: 'task.delivered', version: task.revision, payload: { task: task.id, agent: author, model: text(payload.model, 'model'), result: payload.result ?? null } }]
    if (task.peerReview && state.mode === 'agent') out.push({ type: 'user.notified', version: task.revision, payload: { task: task.id, reason: 'This task needs a review by another agent. Solo recruits none: its criteria stay unmet.' } })
    return out
  },

  'task.verdict'({ state, payload, author }) {
    const task = knownTask(state, payload.task)
    need(task.state === 'review', `task: not in review (${task.state})`)
    need(task.revision === payload.revision, `task: revision ${task.revision} expected, got ${payload.revision}`)
    const { verdict, method } = payload
    need(verdict === 'pass' || verdict === 'fail', 'verdict: pass or fail')
    if (method === 'self') need(author === task.producer, 'review: a self-check is made by the producer')
    else if (method === 'independent_review') need(state.agent(author) && author !== task.producer, 'review: another agent is required')
    else if (method === 'test') need(author === 'engine', 'review: only the engine reports a test it ran')
    else if (method === 'user') need(author === 'user', 'review: only the user reports their own decision')
    else throw new Reject(`review: unknown method: ${method}`)
    const evidence = list(payload.evidence, 'evidence')
    if (verdict === 'pass') {
      need(evidence.length > 0, 'proof: a pass needs evidence')
      // A refusal is always heard; only a pass has to be strong enough.
      need(!task.peerReview || method === 'independent_review', 'proof: this task needs a review by another agent')
      need(!(method === 'self' && task.critical && state.mode !== 'agent'), 'proof: a critical task is not checked by its producer')
    }
    const passed = verdict === 'pass'
    const observed = { type: 'competency.observed', version: task.revision, payload: {
      agent: task.producer, model: task.model, domain: task.domain, difficulty: task.difficulty, ok: passed,
      quality: payload.quality === undefined ? null : number(payload.quality, 'quality', 0), method, task: task.id, revision: task.revision } }
    if (passed) {
      /** @type {import('./validate.mjs').Change[]} */
      const out = [{ type: 'task.accepted', version: task.revision, payload: { task: task.id, proof: { method, reviewer: author, evidence } } }, observed]
      for (const t of state.tasks) {
        if (t.state === 'blocked' && t.deps.every(d => d === task.id || state.task(d).state === 'done')) out.push({ type: 'task.ready', version: t.revision, payload: { task: t.id } })
      }
      return out
    }
    const attempts = task.attempts + 1
    return [{ type: 'task.refused', version: task.revision, payload: {
      task: task.id, attempts, revision: task.revision + 1, state: attempts >= task.maxAttempts ? 'failed' : 'ready',
      reviewer: author, method, evidence } }, observed]
  },
}
