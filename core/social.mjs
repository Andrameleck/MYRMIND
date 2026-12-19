// Elementary communication: addressed messages, short threads, routed without any model.
import { need, id, text, list, int } from './validate.mjs'
import { draw } from './util.mjs'

export const INTENTS = ['INFORM', 'ASK', 'REQUEST', 'WARN', 'PROPOSE', 'CHALLENGE', 'REFUTE', 'CONCLUDE']
export const LIMITS = { content: 600, participants: 3, contributions: 6, unread: 5, ttlMs: 600000 }

export const toMessage = r => ({
  id: String(r.id), thread: String(r.thread), from: String(r.sender), to: String(r.recipient), intent: String(r.intent), content: String(r.content),
  evidence: JSON.parse(r.evidence), replyExpected: !!r.reply_expected, expires: Number(r.expires), task: r.task, read: !!r.read, expired: !!r.expired, seq: Number(r.seq),
})
const thread = (db, mission, name) => db.prepare('SELECT * FROM messages WHERE mission = ? AND thread = ? ORDER BY seq').all(mission, name).map(toMessage)

/** The oldest unread messages addressed to this agent, five at most: never the whole history. */
export const inbox = (db, mission, agent) => db.prepare('SELECT * FROM messages WHERE mission = ? AND recipient = ? AND read = 0 AND expired = 0 ORDER BY seq LIMIT ?')
  .all(mission, agent, LIMITS.unread).map(toMessage)

/** Most successes in the domain, then the fewest unanswered requests, then a seeded draw. */
function addressee(db, state, author, domain, seq) {
  need(state.mode === 'squad' || state.mode === 'hive', 'message: addressing by competence needs peers')
  const others = state.agents.filter(a => a.id !== author && a.role !== 'orchestrator' && !['dormant', 'archived'].includes(a.state))
  need(others.length, 'message: no one to address')
  const rank = a => {
    const row = db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(ok), 0) AS s FROM observations WHERE agent = ? AND domain = ? AND counted = 1').get(a.id, domain)
    const load = Number(db.prepare("SELECT COUNT(*) AS n FROM messages WHERE mission = ? AND recipient = ? AND intent = 'REQUEST' AND read = 0").get(state.mission, a.id)?.n)
    return [((a.profile?.competencies?.[domain] ?? 0.5) * 4 + Number(row?.s)) / (4 + Number(row?.n)), -load, draw(state.seed, seq, a.id)]
  }
  return others.map(a => ({ a, r: rank(a) })).sort((x, y) => y.r[0] - x.r[0] || y.r[1] - x.r[1] || y.r[2] - x.r[2])[0].a.id
}

export const socialCommands = {
  'message.send'({ db, mission, state, payload, author, now, seq }) {
    // To a named agent, or to whoever is best placed for a domain: the engine routes a message, it assigns no work.
    const to = typeof payload.to === 'object' && payload.to ? addressee(db, state, author, text(payload.to.domain, 'to.domain'), seq) : text(payload.to, 'to')
    const role = name => state.agent(name)?.role
    need(to === 'user' || state.agent(to), `message: unknown recipient: ${to}`)
    need(to !== author, 'message: not to oneself')
    need(state.mode !== 'agent' || to === 'user' || author === 'user', 'solo: no other agent to write to')
    if (state.mode === 'subagents' && to !== 'user' && author !== 'user') need(role(author) === 'orchestrator' || role(to) === 'orchestrator', 'delegation: sub-agents do not write to each other')
    need(INTENTS.includes(payload.intent), `message: unknown intent: ${payload.intent}`)
    const content = text(payload.content, 'content')
    need(content.length <= LIMITS.content, `message: at most ${LIMITS.content} characters; refer to the rest`)
    const name = payload.thread === undefined ? `thread-${seq + 1}` : id(payload.thread, 'thread')
    const before = thread(db, mission, name)
    const open = db.prepare('SELECT state FROM threads WHERE mission = ? AND id = ?').get(mission, name)
    need(!open || open.state === 'open', `thread: ${open?.state}`)
    need(before.length < LIMITS.contributions, 'thread: contribution limit; close it or raise it to the user')
    const people = new Set([...before.flatMap(m => [m.from, m.to]), author, to])
    need(people.size <= LIMITS.participants, 'thread: at most three participants')
    return [{ type: 'message.sent', version: 1, payload: {
      message: `message-${seq + 1}`, thread: name, from: author, to, intent: payload.intent, content, evidence: list(payload.evidence, 'evidence'),
      replyExpected: payload.replyExpected === true, expires: now + int(payload.ttlMs ?? LIMITS.ttlMs, 'ttlMs', 1), task: payload.task ?? null } }]
  },

  'thread.close'({ db, mission, payload, author }) {
    const messages = thread(db, mission, payload.thread)
    need(messages.length, 'thread: unknown')
    need(author === 'engine' || author === 'user' || messages.some(m => m.from === author || m.to === author), 'thread: not a participant')
    need(['resolved', 'unresolved', 'escalated'].includes(payload.outcome), 'thread: resolved, unresolved or escalated')
    return [{ type: 'thread.closed', version: 1, payload: { thread: payload.thread, outcome: payload.outcome } }]
  },

  /** A question left unanswered becomes a need: whoever asked is told. */
  'message.sweep'({ db, mission, now }) {
    const due = db.prepare('SELECT * FROM messages WHERE mission = ? AND reply_expected = 1 AND expired = 0 AND expires <= ? ORDER BY seq').all(mission, now).map(toMessage)
    return due.filter(m => !thread(db, mission, m.thread).some(r => r.from === m.to && r.seq > m.seq)).flatMap(m => [
      { type: 'message.expired', version: 1, payload: { message: m.id } },
      { type: 'user.notified', version: 1, payload: { task: m.task, reason: `No answer from ${m.to} to ${m.from} (${m.id}).` } },
    ])
  },
}
