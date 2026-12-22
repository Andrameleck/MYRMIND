// command → checks → events → projections, in one transaction. A command has a key: playing it again changes nothing.
// The author of a command is set by the code that receives it (runtime, tool server), never read from a model.
import { openDb, transaction, SCHEMA_VERSION } from './db.mjs'
import { apply, events, view, toEvent } from './state.mjs'
import { assertPlain, hash } from './util.mjs'
import { observe, outcomes } from './adaptive.mjs'
import './context-order.mjs'
import './context-selection.mjs'
import './differential.mjs'
import { logicalSeq, DESCRIPTIVE_EVENTS } from './sequence.mjs'
import { eventCommands, decisionOf, DECISION_SOURCES, instrumented } from './events.mjs'
import { protect, redact, scrub } from './secrets.mjs'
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
  ...sessionCommands, ...routingCommands, ...perimeterCommands, ...planCommands, ...eventCommands }
const ENGINE_ONLY = ['task.lease', 'task.unblock', 'lease.renew', 'lease.sweep', 'task.release', 'activation.start', 'activation.lost', 'activation.finish',
  'context.record', 'message.sweep', 'session.use', 'routing.record', 'changes.record', 'agent.wake', 'population.evaluate', 'operation.record']
// What a closed mission still accepts: the accounting of the calls that were in flight.
const AFTER_CLOSE = ['activation.lost', 'activation.finish', 'operation.record']

/**
 * @typedef {{key: string, type: string, mission: string, author: string, payload?: any, causedBy?: string, correlation?: string}} Command
 * @typedef {{ok: boolean, why?: string, duplicate?: boolean, events: any[]}} Result
 */

/** @param {{path?: string, clock?: {now(): number}, hooks?: {beforeCommit?(command: Command): void}}} [options] */
export function createEngine({ path = ':memory:', clock = { now: () => Date.now() }, hooks = {} } = {}) {
  const db = openDb(path)

  /** @param {Command} raw @returns {Result} */
  function execute(raw) {
    for (const field of ['key', 'type', 'mission', 'author']) text(raw?.[field], field)
    // A secret in the identity of a command (its key, type, mission, author, cause, correlation) can not be hidden without changing what the command IS: it is refused.
    // The refusal is journaled under a neutral key and says where the secret was, never what it was.
    const META = ['key', 'type', 'mission', 'author', 'causedBy', 'correlation']
    const leakedMeta = META.filter(f => typeof raw[f] === 'string' && scrub(raw[f]) !== raw[f])
    const protectedPayload = protect(raw.payload ?? {})
    const leaks = [...leakedMeta.map(f => `${f} of the command`), ...protectedPayload.refused.map(r => `${r.class} field ${r.path}`)]
    const command = leakedMeta.length ? { ...raw, ...Object.fromEntries(leakedMeta.map(f => [f, '(withheld)'])), key: `withheld:${Number(db.prepare('SELECT COALESCE(MAX(seq), 0) AS n FROM events').get()?.n) + 1}` } : raw
    // Descriptive text is masked; what the handlers, the hash and the events see for the rest is exactly what was sent. Nothing is silently altered.
    const payload = leaks.length ? {} : protectedPayload.value
    assertPlain(payload)
    // The hash of a command without a secret is the one it always had; a refusal adds a marker. A command stored by an earlier version (its payload as sent) is recognised too.
    const commandHash = hash(leaks.length ? [command.type, command.mission, command.author, payload, 'withheld'] : [command.type, command.mission, command.author, payload])
    const legacyHash = leaks.length ? null : hash([command.type, command.mission, command.author, raw.payload ?? {}])

    return transaction(db, () => {
      const before = db.prepare('SELECT * FROM events WHERE command_key = ? ORDER BY seq').all(command.key).map(toEvent)
      if (before.length) {
        if (before[0].commandHash !== commandHash && before[0].commandHash !== legacyHash) return { ok: false, why: 'idempotency: this key was used for another command', events: [] }
        const rejected = before.find(e => e.type === 'command.rejected')
        return { ok: !rejected, why: rejected?.payload.why, duplicate: true, events: before }
      }

      const state = view(db, command.mission)
      const now = clock.now()
      let produced
      let why
      try {
        if (leaks.length) throw new Reject(`refused: a secret in ${leaks.join(', ')}; it is not stored and nothing was run from it`)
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
        produced = handler({ state, payload, author: command.author, mission: command.mission, now, db, seq: logicalSeq(db) })
      } catch (error) {
        if (!(error instanceof Reject)) throw error
        why = error.message
        produced = [{ type: 'command.rejected', version: 1, payload: { command: command.type, why, payload } }]
        why = scrub(why)
      }

      // A command with nothing to do still records its key.
      produced = redact(produced) // an error message or a derived text may carry a secret the payload did not
      // The decisions of the existing mechanisms are also journaled in one common form (`efficiency.decision`), by the engine, whatever the organisation: the mechanisms are not touched, and
      // the decision is part of the same command, so a command sent again (a resumed mission) is a duplicate of both.
      if (!why && instrumented(state)) produced = [...produced, ...produced.flatMap((p, i) => {
        const d = DECISION_SOURCES.includes(p.type) ? decisionOf(p, { mode: p.mode ?? state?.mode, author: command.author, sourceKey: `${command.key}#${i}` }) : null
        return d ? [{ type: 'efficiency.decision', version: 1, payload: redact(d) }] : []
      })]
      // Observation mode: what a mechanism would recommend, and what became of it, written after the decision and read by nothing (see core/adaptive.mjs).
      if (!why && instrumented(state)) produced = [...produced, ...redact([...observe({ state, db, produced, key: command.key }), ...outcomes({ state, db, produced, mission: command.mission })])]
      const last = Number(db.prepare('SELECT COALESCE(MAX(seq), 0) AS n FROM events').get()?.n)
      // The logical position of each event, counted without the ones that only describe: what a projection records of "when" (see core/sequence.mjs).
      let counted = logicalSeq(db)
      const lseqs = []
      const event = (p, i) => ({
        id: `ev-${last + i + 1}`, seq: last + i + 1, lseq: lseqs[i] ??= DESCRIPTIVE_EVENTS.includes(p.type) ? counted : ++counted, at: now, run: command.mission, type: p.type, mission: command.mission,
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
    logicalSeq: () => logicalSeq(db),
    lastSeq: () => Number(db.prepare('SELECT COALESCE(MAX(seq), 0) AS n FROM events').get()?.n),
    close: () => db.close(),
  }
}

/** Rebuilds a state from a journal, without any model. */
export function replay(journal, path = ':memory:') {
  const db = openDb(path)
  let counted = 0
  transaction(db, () => { for (const event of journal) apply(db, { ...event, lseq: DESCRIPTIVE_EVENTS.includes(event.type) ? counted : ++counted }) })
  return db
}
