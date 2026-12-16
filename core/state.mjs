// Projections: apply(db, event) is the only writer. It reads the event and the current rows, nothing else, so that
// replaying the journal rebuilds the same state.

const json = value => value === undefined ? null : JSON.stringify(value)
const parse = text => text === null || text === undefined ? null : JSON.parse(text)

export const IN_FLIGHT = ['running', 'unknown']
export const HELD = ['leased', 'running', 'waiting', 'review']

const appliers = {
  'mission.created': (db, e, p) => db.prepare('INSERT INTO goals VALUES (?,?,?,?,?,?,?,NULL)')
    .run(e.mission, e.mode, p.objective, json(p.criteria), json(p.budget), json(p.params), p.seed),
  'budget.raised': (db, e, p) => db.prepare('UPDATE goals SET budget = ? WHERE mission = ?').run(json(p.budget), e.mission),
  'mission.closed': (db, e, p) => db.prepare('UPDATE goals SET status = ? WHERE mission = ?').run(p.status, e.mission),
  'agent.created': (db, e, p) => db.prepare('INSERT INTO agents VALUES (?,?,?,?,?)')
    .run(e.mission, p.agent, p.role, p.parent ?? null, 'available'),
  'task.proposed': (db, e, p) => db.prepare('INSERT INTO tasks VALUES (?,?,?,1,0,?,?,?,?,?,?,?,?,?,NULL,NULL,NULL,NULL)')
    .run(e.mission, p.task, p.state, p.maxAttempts, json(p.deps), json(p.writeSet), json(p.readSet), json(p.criteria),
      p.critical ? 1 : 0, p.peerReview ? 1 : 0, p.difficulty, p.domain),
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
  'task.delivered': (db, e, p) => {
    unlease(db, e, p.task)
    db.prepare("UPDATE tasks SET state = 'review', producer = ?, model = ?, result = ? WHERE mission = ? AND id = ?")
      .run(p.agent, p.model, json(p.result), e.mission, p.task)
  },
  'task.accepted': (db, e, p) => db.prepare("UPDATE tasks SET state = 'done', proof = ? WHERE mission = ? AND id = ?")
    .run(json(p.proof), e.mission, p.task),
  'task.refused': (db, e, p) => db.prepare('UPDATE tasks SET state = ?, revision = ?, attempts = ?, result = NULL WHERE mission = ? AND id = ?')
    .run(p.state, p.revision, p.attempts, e.mission, p.task),
  'competency.observed': (db, e, p) => db.prepare('INSERT INTO observations VALUES (?,?,?,?,?,?,?,?,?,?,?)')
    .run(e.seq, e.mission, p.agent, p.model, p.domain, p.difficulty, p.ok ? 1 : 0, p.quality ?? null, p.method, p.task, p.revision),
  'activation.started': (db, e, p) => db.prepare('INSERT INTO activations VALUES (?,?,?,?,?,?,?,?,?,NULL,NULL,NULL,?,NULL)')
    .run(e.mission, p.activation, p.agent, p.task ?? null, p.revision ?? null, p.action, p.model, 'running', p.estimate, e.at),
  'activation.lost': (db, e, p) => db.prepare("UPDATE activations SET state = 'unknown' WHERE mission = ? AND id = ?").run(e.mission, p.activation),
  'activation.finished': (db, e, p) => db.prepare('UPDATE activations SET state = ?, charged = ?, measured = ?, usage = ?, ended = ? WHERE mission = ? AND id = ?')
    .run(p.outcome, p.charged, p.measured ? 1 : 0, json(p.usage), e.at, e.mission, p.activation),
  // Journalled, no projection.
  'command.rejected': () => {},
  'user.notified': () => {},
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
    lease: leases.get(t.id) ?? null,
  })).sort((a, b) => a.id < b.id ? -1 : 1)
  const agents = rows('agents').map(a => ({ id: String(a.id), role: String(a.role), parent: a.parent, state: String(a.state) }))
    .sort((a, b) => a.id < b.id ? -1 : 1)
  const activations = rows('activations').map(a => ({
    id: String(a.id), agent: String(a.agent), task: a.task, revision: a.revision, action: String(a.action),
    model: String(a.model), state: String(a.state), estimate: Number(a.estimate), charged: a.charged,
    measured: a.measured, usage: parse(a.usage), started: Number(a.started), ended: a.ended,
  }))
  return {
    mission, mode: String(goal.mode), objective: String(goal.objective), criteria: parse(goal.criteria),
    budget: parse(goal.budget), params: parse(goal.params), seed: Number(goal.seed), status: goal.status,
    agents, tasks, activations,
    task: id => tasks.find(t => t.id === id),
    agent: id => agents.find(a => a.id === id),
    activation: id => activations.find(a => a.id === id),
    inFlight: () => activations.filter(a => IN_FLIGHT.includes(a.state)),
  }
}
