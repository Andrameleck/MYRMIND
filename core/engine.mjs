// command → checks → events → projections, in one transaction. A command has a key: playing it again changes nothing.
// The author of a command is set by the code that receives it (runtime, tool server), never read from a model.
import { openDb, transaction, SCHEMA_VERSION } from './db.mjs'
import { apply, events, view, toEvent } from './state.mjs'
import { assertPlain, hash } from './util.mjs'
import { redact } from './secrets.mjs'
import { Reject, need, text } from './validate.mjs'
import { missionCommands } from './missions.mjs'
import { agentCommands } from './agents.mjs'
import { taskCommands } from './tasks.mjs'
import { activationCommands } from './activations.mjs'
import { knowledgeCommands, statusChanges } from './knowledge.mjs'
import { batchCommands } from './batches.mjs'
import { socialCommands } from './social.mjs'
import { contextCommands } from './context.mjs'
import { sessionCommands } from './sessions.mjs'
import { routingCommands } from './routing.mjs'
import { perimeterCommands } from './publication.mjs'
import { planCommands } from './plan.mjs'
import { RULES } from '../strategies/rules.mjs'
import { deposits } from '../strategies/hive/signals.mjs'

const COMMANDS = { ...missionCommands, ...agentCommands, ...taskCommands, ...activationCommands,
  ...knowledgeCommands, ...batchCommands, ...socialCommands, ...contextCommands,
  ...sessionCommands, ...routingCommands, ...perimeterCommands, ...planCommands }
const ENGINE_ONLY = ['task.lease', 'task.unblock', 'lease.renew', 'lease.sweep', 'task.release', 'activation.start', 'activation.lost', 'activation.finish',
  'context.record', 'message.sweep', 'session.use', 'routing.record', 'changes.record', 'agent.wake', 'population.evaluate']
// What a closed mission still accepts: the accounting of the calls that were in flight.
const AFTER_CLOSE = ['activation.lost', 'activation.finish']

/**
 * @typedef {{key: string, type: string, mission: string, author: string, payload?: any, causedBy?: string, correlation?: string}} Command
 * @typedef {{ok: boolean, why?: string, duplicate?: boolean, events: any[]}} Result
 */

/** @param {{path?: string, clock?: {now(): number}, hooks?: {beforeCommit?(command: Command): void}}} [options] */
export function createEngine({ path = ':memory:', clock = { now: () => Date.now() }, hooks = {} } = {}) {
  const db = openDb(path)

  /** @param {Command} command @returns {Result} */
  function execute(command) {
    for (const field of ['key', 'type', 'mission', 'author']) text(command?.[field], field)
    // Nothing a secret touched is written: the handlers, the hash of the command and the events only ever see the redacted payload.
    const payload = redact(command.payload ?? {})
    assertPlain(payload)
    const commandHash = hash([command.type, command.mission, command.author, payload])

    return transaction(db, () => {
      const before = db.prepare('SELECT * FROM events WHERE command_key = ? ORDER BY seq').all(command.key).map(toEvent)
      if (before.length) {
        if (before[0].commandHash !== commandHash) return { ok: false, why: 'idempotency: this key was used for another command', events: [] }
        const rejected = before.find(e => e.type === 'command.rejected')
        return { ok: !rejected, why: rejected?.payload.why, duplicate: true, events: before }
      }

      const state = view(db, command.mission)
      const now = clock.now()
      let produced
      let why
      try {
        const handler = COMMANDS[command.type]
        need(handler, `unknown command: ${command.type}`)
        need(state || command.type === 'mission.create', `mission: unknown: ${command.mission}`)
        need(!ENGINE_ONLY.includes(command.type) || command.author === 'engine', `${command.type}: reserved to the engine`)
        if (state) {
          need(!state.status || AFTER_CLOSE.includes(command.type), `mission: closed (${state.status})`)
          need(command.author === 'engine' || command.author === 'user' || state.agent(command.author), `author: unknown: ${command.author}`)
          const forbidden = RULES[state.mode].check({ ...command, payload }, state)
          need(!forbidden, forbidden ?? '')
        }
        produced = handler({ state, payload, author: command.author, mission: command.mission, now, db, seq: Number(db.prepare('SELECT COALESCE(MAX(seq), 0) AS n FROM events').get()?.n) })
      } catch (error) {
        if (!(error instanceof Reject)) throw error
        why = error.message
        produced = [{ type: 'command.rejected', version: 1, payload: { command: command.type, why, payload } }]
      }

      // A command with nothing to do still records its key.
      produced = redact(produced) // an error message or a derived text may carry a secret the payload did not
      const last = Number(db.prepare('SELECT COALESCE(MAX(seq), 0) AS n FROM events').get()?.n)
      const event = (p, i) => ({
        id: `ev-${last + i + 1}`, seq: last + i + 1, at: now, run: command.mission, type: p.type, mission: command.mission,
        mode: p.mode ?? state?.mode ?? 'none', schemaVersion: SCHEMA_VERSION, idempotencyKey: `${command.key}#${i}`,
        commandKey: command.key, commandHash, author: command.author, causedBy: command.causedBy,
        correlation: command.correlation, version: p.version, payload: p.payload,
      })
      const stored = produced.map(event)
      for (const e of stored) apply(db, e)
      // Statuses follow from the evidence: recomputed after any change to knowledge, in the same transaction.
      if (stored.some(e => /^(claim|evidence|batch|decision)\./.test(e.type))) {
        for (const change of statusChanges(db)) {
          const e = event(change, stored.length)
          apply(db, e)
          stored.push(e)
        }
      }
      // The stigmergy engine projects what happened into signals.
      if (state?.mode === 'hive') {
        for (const change of deposits(db, command.mission, stored, now)) {
          const e = event(change, stored.length)
          apply(db, e)
          stored.push(e)
        }
      }
      hooks.beforeCommit?.(command)
      return { ok: why === undefined, why, events: stored }
    })
  }

  return {
    db,
    clock,
    execute,
    view: mission => view(db, mission),
    events: (after = 0) => events(db, after),
    lastSeq: () => Number(db.prepare('SELECT COALESCE(MAX(seq), 0) AS n FROM events').get()?.n),
    close: () => db.close(),
  }
}

/** Rebuilds a state from a journal, without any model. */
export function replay(journal, path = ':memory:') {
  const db = openDb(path)
  transaction(db, () => { for (const event of journal) apply(db, event) })
  return db
}
