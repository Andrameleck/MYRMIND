// The stigmergy engine: events deposit signals, signals evaporate, and what is still needed keeps a floor computed
// from the real state (HIVE p.7-8). A signal orients behaviour; it is never a proof, a right or a lock.
// Diffusion is off (d = 0).

const MINUTE = 60000
export const HALF_LIFE = { activity: 10 * MINUTE, exploration: 30 * MINUTE }
const DEFAULT_HALF_LIFE = 30 * MINUTE

export const decayed = (value, channel, elapsed) => value * Math.exp(-Math.LN2 * Math.max(0, elapsed) / (HALF_LIFE[channel] ?? DEFAULT_HALF_LIFE))

/** What an accepted event deposits: [node, channel, amount]. */
function deposit(event) {
  const p = event.payload
  const node = `task:${p.task}`
  switch (event.type) {
    case 'task.proposed': return [[node, 'opportunity', 0.3], [node, 'exploration', p.requirements?.need === 'explore' ? 0.5 : 0.1]]
    case 'task.ready': return [[node, 'opportunity', 0.3]]
    case 'task.refused': return [[node, 'error', 0.6], [node, 'failure', 0.4], [node, 'uncertainty', 0.3]]
    case 'task.accepted': return [[node, 'validation', 1]]
    case 'task.released': return [[node, 'failure', 0.2]]
    case 'message.sent': return p.intent === 'REQUEST' && p.task ? [[node, 'uncertainty', 0.3]] : []
    default: return []
  }
}

/** Events to add after a command in a hive mission. */
export function deposits(db, mission, events, now) {
  const out = []
  const values = new Map()
  for (const event of events) {
    for (const [node, channel, amount] of deposit(event)) {
      const key = `${node} ${channel}`
      if (!values.has(key)) {
        const row = db.prepare('SELECT value, at FROM signals WHERE mission = ? AND node = ? AND channel = ?').get(mission, node, channel)
        values.set(key, { node, channel, value: row ? decayed(Number(row.value), channel, now - Number(row.at)) : 0 })
      }
      const entry = values.get(key)
      entry.value = Math.min(1, entry.value + amount)
    }
  }
  for (const v of values.values()) out.push({ type: 'signal.deposited', version: 1, payload: { node: v.node, channel: v.channel, value: Math.round(v.value * 1e6) / 1e6 } })
  return out
}

/** The floor of a task: a red test stays a need however old its trace is. A waiting need grows with its age. */
export function floor(task, channel, waitedMs) {
  switch (channel) {
    case 'opportunity': return task.state === 'ready' ? Math.min(1, 0.5 + 0.05 * waitedMs / MINUTE) : 0
    case 'urgency': return task.critical && task.state !== 'done' ? 0.8 : 0
    case 'uncertainty': return task.state === 'review' ? Math.min(1, 0.7 + 0.05 * waitedMs / MINUTE) : 0
    case 'error': return task.revision > 1 && task.state === 'ready' ? 0.6 : 0
    case 'activity': return task.lease ? 1 : 0
    default: return 0
  }
}

/** P = max(evaporated deposit, floor), for every channel of a task. */
export function perceive(db, mission, task, now, since = now) {
  const rows = new Map(db.prepare('SELECT channel, value, at FROM signals WHERE mission = ? AND node = ?').all(mission, `task:${task.id}`)
    .map(r => [String(r.channel), decayed(Number(r.value), String(r.channel), now - Number(r.at))]))
  return Object.fromEntries(['urgency', 'opportunity', 'exploration', 'uncertainty', 'error', 'activity', 'validation', 'failure', 'maintenance']
    .map(c => [c, Math.max(rows.get(c) ?? 0, floor(task, c, now - since))]))
}
