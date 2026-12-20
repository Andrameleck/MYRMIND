// Projections: apply(db, event) is the only writer. It reads the event and the current rows, nothing else, so that
// replaying the journal rebuilds the same state.

import { judge, RULE } from './observations.mjs'

const json = value => value === undefined ? null : JSON.stringify(value)
const parse = text => text === null || text === undefined ? null : JSON.parse(text)

export const IN_FLIGHT = ['running', 'unknown']
// Tasks whose files may not be touched by another. A parked task (validation impossible in this mode) is not one.
export const HELD = ['leased', 'running', 'waiting', 'review']
export const MODEL_KINDS = ['cognitive', 'hybrid']

const appliers = {
  'mission.created': (db, e, p) => db.prepare('INSERT INTO goals VALUES (?,?,?,?,?,?,?,NULL)')
    .run(e.mission, e.mode, p.objective, json(p.criteria), json(p.budget), json(p.params), p.seed),
  'budget.raised': (db, e, p) => db.prepare('UPDATE goals SET budget = ? WHERE mission = ?').run(json(p.budget), e.mission),
  'mission.closed': (db, e, p) => db.prepare('UPDATE goals SET status = ? WHERE mission = ?').run(p.status, e.mission),
  'agent.created': (db, e, p) => db.prepare('INSERT INTO agents VALUES (?,?,?,?,?,?)')
    .run(e.mission, p.agent, p.role, p.parent ?? null, 'available', json(p.profile)),
  'agent.profiled': (db, e, p) => db.prepare('UPDATE agents SET profile = ? WHERE mission = ? AND id = ?').run(json(p.profile), e.mission, p.agent),
  'task.assigned': (db, e, p) => db.prepare('UPDATE tasks SET assignee = ? WHERE mission = ? AND id = ?').run(p.agent, e.mission, p.task),
  'decision.recorded': (db, e, p) => db.prepare('INSERT INTO decisions VALUES (?,?,?,?)').run(e.mission, p.decision, p.task ?? null, json(p)),
  'agent.state': (db, e, p) => db.prepare('UPDATE agents SET state = ? WHERE mission = ? AND id = ?').run(p.state, e.mission, p.agent),
  'signal.deposited': (db, e, p) => db.prepare('INSERT INTO signals VALUES (?,?,?,?,?) ON CONFLICT (mission, node, channel) DO UPDATE SET value = excluded.value, at = excluded.at')
    .run(e.mission, p.node, p.channel, p.value, e.at),
  'population.evaluated': (db, e, p) => db.prepare('INSERT INTO population VALUES (?,?,?,?,?) ON CONFLICT (mission) DO UPDATE SET epoch = excluded.epoch, target = excluded.target, above = excluded.above, below = excluded.below')
    .run(e.mission, p.epoch, p.target, p.above, p.below),
  'task.proposed': (db, e, p) => db.prepare('INSERT INTO tasks VALUES (?,?,?,1,0,?,?,?,?,?,?,?,?,?,NULL,NULL,NULL,NULL,?,?,?,NULL,NULL)')
    .run(e.mission, p.task, p.state, p.maxAttempts, json(p.deps), json(p.writeSet), json(p.readSet), json(p.criteria),
      p.critical ? 1 : 0, p.peerReview ? 1 : 0, p.difficulty, p.domain, p.title, p.kind, json(p.requirements)),
  'task.ready': (db, e, p) => setTask(db, e, p.task, 'ready'),
  'task.leased': (db, e, p) => {
    db.prepare('INSERT INTO leases VALUES (?,?,?,?,?)').run(e.mission, p.task, p.agent, e.seq, p.expires)
    setTask(db, e, p.task, 'leased')
  },
  'lease.renewed': (db, e, p) => db.prepare('UPDATE leases SET expires = ? WHERE mission = ? AND task = ?').run(p.expires, e.mission, p.task),
  'task.started': (db, e, p) => setTask(db, e, p.task, 'running'),
  'task.released': (db, e, p) => {
    unlease(db, e, p.task)
    db.prepare('UPDATE tasks SET state = ?, attempts = ? WHERE mission = ? AND id = ?').run(p.state, p.attempts, e.mission, p.task)
  },
  'task.blocked': (db, e, p) => { unlease(db, e, p.task); setTask(db, e, p.task, 'waiting') },
  'task.unverifiable': (db, e, p) => { unlease(db, e, p.task); setTask(db, e, p.task, p.scope === 'mission' && !p.mandatory ? 'cancelled' : 'waiting') },
  'task.unplaceable': (db, e, p) => { unlease(db, e, p.task); setTask(db, e, p.task, 'waiting') },
  'task.delivered': (db, e, p) => {
    unlease(db, e, p.task)
    db.prepare('UPDATE tasks SET state = ?, producer = ?, model = ?, result = ?, overtaken = NULL WHERE mission = ? AND id = ?')
      .run(p.park ? 'parked' : 'review', p.agent, p.model, json(p.result), e.mission, p.task)
  },
  'task.overtaken': (db, e, p) => db.prepare('UPDATE tasks SET overtaken = ? WHERE mission = ? AND id = ?').run(p.by, e.mission, p.task),
  'task.accepted': (db, e, p) => db.prepare("UPDATE tasks SET state = 'done', proof = ? WHERE mission = ? AND id = ?")
    .run(json(p.proof), e.mission, p.task),
  'task.refused': (db, e, p) => db.prepare('UPDATE tasks SET state = ?, revision = ?, attempts = ?, result = NULL WHERE mission = ? AND id = ?')
    .run(p.state, p.revision, p.attempts, e.mission, p.task),
  // Every observation is kept. `counted` says whether it enters an estimate of competence, `excluded` why not (core/observations.mjs).
  'competency.observed': (db, e, p) => {
    const v = judge(db, e)
    db.prepare('INSERT INTO observations (seq, mission, agent, model, domain, difficulty, ok, quality, method, task, revision, proof, origin, certainty, activation, counted, excluded, rule) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(e.seq, e.mission, p.agent, p.model, p.domain, p.difficulty, p.ok ? 1 : 0, p.quality ?? null, p.method, p.task, p.revision, v.proof, v.origin, v.certainty, p.activation ?? null, v.counted ? 1 : 0, v.reason, RULE)
  },
  'activation.started': (db, e, p) => db.prepare('INSERT INTO activations VALUES (?,?,?,?,?,?,?,?,?,?,?,NULL,NULL,NULL,?,NULL,NULL,NULL,?)')
    .run(e.mission, p.activation, p.agent, p.task ?? null, p.revision ?? null, p.action, p.model, p.kind, p.estimateMs, 'running', p.estimate, e.at, json(p.follow)),
  'activation.lost': (db, e, p) => {
    db.prepare("UPDATE activations SET state = 'unknown' WHERE mission = ? AND id = ?").run(e.mission, p.activation)
    db.prepare("UPDATE sessions SET state = 'broken' WHERE mission = ? AND activation = ?").run(e.mission, p.activation)
  },
  'activation.finished': (db, e, p) => {
    db.prepare('UPDATE activations SET state = ?, charged = ?, measured = ?, usage = ?, ended = ?, verdict = ? WHERE mission = ? AND id = ?')
      .run(p.outcome, p.charged, p.measured ? 1 : 0, json(p.usage), e.at, p.verdict ?? null, e.mission, p.activation)
    const size = (p.usage?.input ?? 0) + (p.usage?.cacheRead ?? 0) + (p.usage?.output ?? 0)
    db.prepare('UPDATE sessions SET context = context + ?, state = ? WHERE mission = ? AND activation = ?').run(size, p.outcome === 'ok' ? 'open' : 'broken', e.mission, p.activation)
  },
  'session.used': (db, e, p) => db.prepare(`INSERT INTO sessions VALUES (?,?,?,?,1,0,'open',?,?)
    ON CONFLICT (mission, id) DO UPDATE SET turns = turns + 1, state = 'open', activation = excluded.activation, seq = excluded.seq`)
    .run(e.mission, p.session, p.agent, p.resource, p.activation, e.seq),
  'changes.recorded': (db, e, p) => db.prepare('UPDATE activations SET changes = ? WHERE mission = ? AND id = ?').run(json(p.changes), e.mission, p.activation),
  'task.quarantined': (db, e, p) => { unlease(db, e, p.task); setTask(db, e, p.task, 'waiting') },
  'routing.decided': () => {},
  // Journaled for the measures and the comparison of organisations: no state follows from them.
  'operation.result': () => {},
  'efficiency.decision': () => {},
  'recommendation.recorded': () => {},
  'recommendation.outcome': () => {},
  'plan.noted': () => {},
  'intent.chosen': () => {},
  'directive.refused': () => {},
  'task.cancelled': (db, e, p) => setTask(db, e, p.task, 'cancelled'),
  'task.amended': (db, e, p) => db.prepare('UPDATE tasks SET deps = ?, difficulty = ?, state = ? WHERE mission = ? AND id = ?').run(json(p.deps), p.difficulty, p.state, e.mission, p.task),
  'task.stalled': (db, e, p) => { unlease(db, e, p.task); setTask(db, e, p.task, 'waiting') },
  'task.reopened': (db, e, p) => db.prepare("UPDATE tasks SET state = 'ready', revision = ?, result = NULL, producer = NULL, overtaken = NULL WHERE mission = ? AND id = ?").run(p.revision, e.mission, p.task),
  'claim.asserted': (db, e, p) => {
    db.prepare('INSERT INTO claims VALUES (?,1,?,?,?,?,?,?,?,?,?,NULL,0,NULL,NULL,?,?)').run(p.claim, e.mission, p.batch ?? null, p.author,
      p.scope, p.kind, p.text, json(p.conditions), json(p.files), 'candidate', p.reviewAfter ?? null, (e.lseq ?? e.seq))
    db.prepare('INSERT INTO claim_history VALUES (?,1,?,?,?)').run(p.claim, (e.lseq ?? e.seq), p.text, json(p.conditions))
  },
  'claim.revised': (db, e, p) => {
    db.prepare('UPDATE claims SET revision = ?, text = ?, conditions = ?, files = ?, review = NULL, stale = NULL, seq = ? WHERE id = ?')
      .run(p.revision, p.text, json(p.conditions), json(p.files), (e.lseq ?? e.seq), p.claim)
    db.prepare('INSERT INTO claim_history VALUES (?,?,?,?,?)').run(p.claim, p.revision, (e.lseq ?? e.seq), p.text, json(p.conditions))
  },
  'evidence.attached': (db, e, p) => db.prepare('INSERT INTO evidence (id, claim, revision, type, ref, author, strength, judged) VALUES (?,?,?,?,?,?,?,?)').run(p.evidence, p.claim, p.revision, p.type, p.ref, p.author, p.strength, p.judged ?? null),
  'evidence.judged': (db, e, p) => db.prepare('UPDATE evidence SET judged = ? WHERE id = ?').run(p.verdict, p.evidence),
  'claim.linked': (db, e, p) => db.prepare('INSERT OR IGNORE INTO links VALUES (?,?,?)').run(p.from, p.type, p.to),
  'claim.reviewed': (db, e, p) => db.prepare('UPDATE claims SET review = ?, seq = ? WHERE id = ?').run(json(p.review), (e.lseq ?? e.seq), p.claim),
  'claim.rejected': (db, e, p) => db.prepare('UPDATE claims SET rejected = 1, seq = ? WHERE id = ?').run((e.lseq ?? e.seq), p.claim),
  'claim.staled': (db, e, p) => db.prepare('UPDATE claims SET stale = ?, seq = ? WHERE id = ?').run(p.reason, (e.lseq ?? e.seq), p.claim),
  'claim.superseded': (db, e, p) => db.prepare('UPDATE claims SET superseded_by = ?, seq = ? WHERE id = ?').run(p.by, (e.lseq ?? e.seq), p.claim),
  'claim.status': (db, e, p) => db.prepare('UPDATE claims SET status = ? WHERE id = ?').run(p.status, p.claim),
  'claim.promoted': (db, e, p) => db.prepare('UPDATE claims SET scope = ?, seq = ? WHERE id = ?').run(p.scope, (e.lseq ?? e.seq), p.claim),
  'batch.opened': (db, e, p) => {
    db.prepare("INSERT INTO batches VALUES (?,?,'open',?)").run(e.mission, p.batch, e.seq)
    for (const task of p.tasks) db.prepare('INSERT INTO batch_tasks VALUES (?,?,?)').run(e.mission, p.batch, task)
    for (const c of p.snapshot) db.prepare('INSERT INTO batch_snapshot VALUES (?,?,?,?)').run(e.mission, p.batch, c.id, json(c))
  },
  'batch.entered': (db, e, p) => db.prepare('INSERT OR IGNORE INTO batch_agents VALUES (?,?,?)').run(e.mission, p.batch, p.agent),
  'batch.joined': (db, e, p) => db.prepare("UPDATE batches SET state = 'joined' WHERE mission = ? AND id = ?").run(e.mission, p.batch),
  'claim.published': (db, e, p) => db.prepare('UPDATE claims SET batch = NULL, seq = ? WHERE id = ?').run(e.lseq ?? e.seq, p.claim),
  'message.sent': (db, e, p) => {
    db.prepare("INSERT OR IGNORE INTO threads VALUES (?,?,'open')").run(e.mission, p.thread)
    db.prepare('INSERT INTO messages VALUES (?,?,?,?,?,?,?,?,?,?,?,0,0,?)').run(p.message, e.mission, p.thread, p.from, p.to, p.intent,
      p.content, json(p.evidence), p.replyExpected ? 1 : 0, p.expires, p.task ?? null, e.seq)
  },
  'thread.closed': (db, e, p) => db.prepare('UPDATE threads SET state = ? WHERE mission = ? AND id = ?').run(p.outcome, e.mission, p.thread),
  'message.expired': (db, e, p) => db.prepare('UPDATE messages SET expired = 1 WHERE id = ?').run(p.message),
  'context.built': (db, e, p) => { for (const id of p.messages) db.prepare('UPDATE messages SET read = 1 WHERE id = ?').run(id) },
  // Journalled, no projection.
  'command.rejected': () => {},
  'user.notified': () => {},
  'check.recorded': () => {},
  'loop.decided': () => {},
}

const setTask = (db, e, task, state) => db.prepare('UPDATE tasks SET state = ? WHERE mission = ? AND id = ?').run(state, e.mission, task)
const unlease = (db, e, task) => db.prepare('DELETE FROM leases WHERE mission = ? AND task = ?').run(e.mission, task)

export function apply(db, event) {
  const applier = appliers[event.type]
  if (!applier) throw new Error(`unknown event type: ${event.type}`)
  db.prepare('INSERT INTO events VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(
    event.seq, event.id, event.at, event.run, event.type, event.mission, event.mode, event.schemaVersion,
    event.idempotencyKey, event.commandKey, event.commandHash, event.author, event.causedBy ?? null,
    event.correlation ?? null, event.version, JSON.stringify(event.payload))
  applier(db, event, event.payload)
}

export function events(db, after = 0) {
  return db.prepare('SELECT * FROM events WHERE seq > ? ORDER BY seq').all(after).map(toEvent)
}

export const toEvent = r => ({
  id: r.id, seq: r.seq, at: r.at, run: r.run, type: r.type, mission: r.mission, mode: r.mode,
  schemaVersion: r.schema_version, idempotencyKey: r.idempotency_key, commandKey: r.command_key,
  commandHash: r.command_hash, author: r.author, causedBy: r.caused_by ?? undefined,
  correlation: r.correlation ?? undefined, version: r.version, payload: JSON.parse(r.payload),
})

/** Read-only picture of one mission, for the engine checks and the strategies. */
export function view(db, mission) {
  const goal = db.prepare('SELECT * FROM goals WHERE mission = ?').get(mission)
  if (!goal) return null
  const rows = table => db.prepare(`SELECT * FROM ${table} WHERE mission = ?`).all(mission)
  const leases = new Map(rows('leases').map(l => [l.task, { agent: String(l.agent), token: Number(l.token), expires: Number(l.expires) }]))
  const tasks = rows('tasks').map(t => ({
    id: String(t.id), state: String(t.state), revision: Number(t.revision), attempts: Number(t.attempts),
    maxAttempts: Number(t.max_attempts), deps: parse(t.deps), writeSet: parse(t.write_set), readSet: parse(t.read_set),
    criteria: parse(t.criteria), critical: !!t.critical, peerReview: !!t.peer_review, difficulty: Number(t.difficulty),
    domain: String(t.domain), producer: t.producer, model: t.model, result: parse(t.result), proof: parse(t.proof),
    title: String(t.title), kind: String(t.kind), requirements: parse(t.requirements), overtaken: t.overtaken, assignee: t.assignee,
    lease: leases.get(t.id) ?? null,
  })).sort((a, b) => a.id < b.id ? -1 : 1)
  const agents = rows('agents').map(a => ({ id: String(a.id), role: String(a.role), parent: a.parent, state: String(a.state), profile: parse(a.profile) }))
    .sort((a, b) => a.id < b.id ? -1 : 1)
  const activations = rows('activations').map(a => ({
    id: String(a.id), agent: String(a.agent), task: a.task, revision: a.revision, action: String(a.action),
    model: a.model, kind: String(a.kind), estimateMs: Number(a.estimate_ms), state: String(a.state), estimate: Number(a.estimate), charged: a.charged,
    measured: a.measured, usage: parse(a.usage), started: Number(a.started), ended: a.ended, verdict: a.verdict, changes: parse(a.changes), follow: parse(a.follow),
  }))
  const batches = rows('batches').map(b => ({
    id: String(b.id), state: String(b.state),
    tasks: rows('batch_tasks').filter(r => r.batch === b.id).map(r => String(r.task)).sort(),
    agents: rows('batch_agents').filter(r => r.batch === b.id).map(r => String(r.agent)).sort(),
  }))
  return {
    mission, batches, mode: String(goal.mode), objective: String(goal.objective), criteria: parse(goal.criteria),
    budget: parse(goal.budget), params: parse(goal.params), seed: Number(goal.seed), status: goal.status,
    agents, tasks, activations,
    task: id => tasks.find(t => t.id === id),
    agent: id => agents.find(a => a.id === id),
    activation: id => activations.find(a => a.id === id),
    inFlight: () => activations.filter(a => IN_FLIGHT.includes(a.state)),
    modelCalls: () => activations.filter(a => IN_FLIGHT.includes(a.state) && MODEL_KINDS.includes(a.kind)),
    /** The open batch that isolates this agent, if any. */
    batchOf: agent => batches.find(b => b.state === 'open' && b.agents.includes(agent)),
  }
}
