// A real mission on a project of the user: the one entry point of the new core for the command line and the extension.
// Everything is in <project>/.myrmind: one journal for all missions, so that established knowledge carries over.
import { renameSync, mkdirSync, writeFileSync, existsSync, readFileSync, chmodSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { createEngine } from '../core/engine.mjs'
import { createRuntime } from '../core/runtime.mjs'
import { report } from '../core/measures.mjs'

/** The checks the engine itself ran on a task's delivery: recorded by the adapter, never read from what an author wrote. */
function checksOf(result) {
  return Array.isArray(result?.checks) ? result.checks.filter(c => c && typeof c.command === 'string' && typeof c.pass === 'boolean') : []
}
/**
 * What kind of proof the checks the engine ran on THIS revision support, from the journal: those run when the work was delivered and those run since (a check that the
 * person's command made after the delivery is recorded there, not in the result). Not trivial, passed, of the current revision, and not overtaken by later changes;
 * null when none is admissible. It is the proof of the CHECKS: a person's acceptance is `accepted` / `awaitingPerson`, apart.
 */
function proofOf(task, events) {
  if (task.overtaken) return null
  return proofFromJournal(events.filter(e => e.type === 'check.recorded' && e.payload.task === task.id).map(e => e.payload), task.revision)
}
/** 'passed' only when a check the engine ran exited successfully on the current delivery; 'trivial' when the only checks that passed prove nothing about the work (`true`, `echo ok`); 'failed' when one ran and none passed; 'stale' when later changes overtook it; else 'none'. */
function validationOf(task) {
  const checks = checksOf(task.result)
  // A check belongs to the revision it ran on: once the files it covered changed under the delivery, it proves nothing.
  return !checks.length ? 'none' : task.overtaken ? 'stale' : checks.some(c => c.pass && !c.trivial) ? 'passed' : checks.some(c => c.pass) ? 'trivial' : 'failed'
}
import { expand } from '../core/registry.mjs'
import { ledger } from '../core/resources.mjs'
import { extentOf, allClaims, readable } from '../core/knowledge.mjs'
import { snapshot } from '../core/perimeter.mjs'
import { proofFromJournal } from '../core/loop.mjs'
import * as skills from './skills.mjs'
import * as profiles from './profiles.mjs'
import { migrate } from '../core/migrate.mjs'
import { hold } from './activity.mjs'
import { ensureStore, clientsDir, projectId, locate } from './storage.mjs'
import { readConfig } from './store.mjs'
import { MODEL_KINDS } from '../core/state.mjs'
import { MODES } from '../strategies/rules.mjs'
import { POLICIES } from '../strategies/index.mjs'
import { createAgentAdapter } from '../adapters/agent.mjs'
import { confined } from '../adapters/sandbox.mjs'
import { missingOperations, operationsFor } from '../core/operations.mjs'
import { judge, narrowest } from '../core/autonomy.mjs'
import { openaiBackend } from '../adapters/backends/openai.mjs'
import { codexBackend } from '../adapters/backends/codex.mjs'
import { claudeBackend, claudeUnavailable } from '../adapters/backends/claude.mjs'
import { CODEX_TOOLS_OFFERED, CODEX_TOOLS_CLOSED } from '../adapters/codex-access.mjs'
import { fakeBackend } from '../adapters/backends/fake.mjs'
import { keepSessions, redact, scrub } from '../core/secrets.mjs'
import { JOURNAL_FORMAT } from '../core/events.mjs'

const CLIENTS = ['codex', 'claude']
export const BACKENDS = { openai: openaiBackend, codex: codexBackend, claude: claudeBackend, fake: fakeBackend }
export const DEFAULT_BUDGET = { tokens: 200000, maxActivations: 60, maxConcurrent: 3, maxModelCalls: 20 }
const ESTIMATE = 8000

/**
 * @typedef {{id: string, backend: keyof typeof BACKENDS, model: string, effort?: string, kind?: string, provider?: string, contextWindow?: number,
 *            maxParallel?: number, price?: any, dataLeaves?: boolean} & Record<string, any>} Access
 * One way of reaching a model, as the user describes it. The first one that is admissible is used.
 */

/** For each subscription access, the accesses billed per use (an API with a key that is not on this machine or network, or a
 *  Claude access allowed to bill): when its quota is used up they are not used instead of it. */
export function paidAfter(accesses) {
  const paid = accesses.filter(a => (a.backend === 'openai' && a.apiKeyEnv && (a.dataLeaves ?? true)) || (a.backend === 'claude' && a.allowBilled)).map(a => a.id)
  return Object.fromEntries(accesses.filter(a => CLIENTS.includes(a.backend)).map(a => [a.id, paid.filter(id => id !== a.id)]))
}

/** The registry the router reads, from the accesses the user declared. Backend settings stay out of it. */
export function registryOf(accesses) {
  const models = new Map()
  for (const a of accesses) {
    const known = models.get(a.model)
    models.set(a.model, { id: a.model, capabilities: ['code'], contextWindow: Math.max(known?.contextWindow ?? 0, a.contextWindow ?? 128000),
      efforts: [...new Set([...known?.efforts ?? [], ...(a.effort ? [a.effort] : [])])] })
  }
  const kinds = { codex: 'subscription', claude: 'subscription', openai: 'private', fake: 'local' }
  return { models: [...models.values()], accesses: accesses.map(a => ({
    id: a.id, model: a.model, provider: a.provider ?? a.backend, adapter: a.backend, kind: a.kind ?? kinds[a.backend],
    maxParallel: a.maxParallel ?? 2, contextWindow: a.contextWindow ?? 128000, modalities: a.modalities,
    operational: { structured: true, cancel: true, ...(a.modalities?.some(m => m !== 'managed') ? { tools: true } : {}), ...(CLIENTS.includes(a.backend) ? { resume: true } : {}) },
    ...(a.effort ? { efforts: [a.effort] } : {}), ...(a.price ? { price: a.price } : {}),
    // The sandbox is ours, so a client with tools is only as free as it lets them be.
    security: { dataLeaves: a.dataLeaves ?? a.backend !== 'fake', sandboxed: confined() } })) }
}

/** The data folder of the project, where the user authorised it; nothing is created without that consent. */
/** A team or a hive of at least this many agents or tasks is shown to the person before it runs (unless they chose otherwise). */
const LARGE_PLAN = 3
export const stateDir = workspace => ensureStore(workspace).dir
/** The data of a project is migrated, after a consistent backup, before it is opened; a newer schema is never touched. */
/** @param {string} workspace @param {{now(): number}} [clock] the clock of the engine: the real one unless a test supplies its own (issue #35) */
export function open(workspace, clock) {
  const dir = stateDir(workspace)
  migrate(join(dir, 'core.sqlite'), { backups: join(dir, 'backups') })
  return createEngine({ path: join(dir, 'core.sqlite'), ...(clock ? { clock } : {}) })
}

const user = (engine, mission) => (type, payload) => engine.execute({ key: `${mission}:user:${type}:${engine.lastSeq()}`, type, mission, author: 'user', payload })

/** The organisation a team or a hive planned, shown before it starts, when it is large enough to cost something. The person
 *  decides: launch it, run it as one agent, or cancel. Nothing is asked for a small plan, and `approval: 'never'` asks for nothing. */
const approvalFile = (workspace, mission) => join(stateDir(workspace), 'runs', mission, 'approval.json')
function approvalOf(workspace, mission) {
  try { return JSON.parse(readFileSync(approvalFile(workspace, mission), 'utf8')) } catch { return null }
}

/** The last suspension for inactivity, if nothing has started since (a mission that was resumed is no longer suspended) and the mission is not closed. */
function suspension(events, status) {
  if (status) return null
  const last = events.findLastIndex(e => e.type === 'plan.noted' && e.payload.kind === 'suspended')
  if (last < 0 || events.slice(last + 1).some(e => e.type === 'activation.started')) return null
  const { cause, epochs, elapsedMs, residualRisk, reason } = events[last].payload
  return { cause, epochs, elapsedMs, residualRisk, reason }
}

/** A recorded access as it is used now: with MYRMIND's tools, whatever modality the mission recorded. */
const commonTools = r => r.modality && r.modality !== 'managed' ? { ...r, modality: 'managed', operations: operationsFor('managed'), capabilities: r.capabilities.filter(c => c !== 'tools') } : r

const permissionsDir = (workspace, mission) => join(stateDir(workspace), 'runs', mission, 'permissions')

/** Asked when a write or a command is about to happen: null to go on, else why not. The profile is read at that moment, and
 *  again after the person's answer. No answer, a stop or a pause is a refusal. */
async function permit({ workspace, mission, action, ceiling, onEvent, answerIn, signal }) {
  const first = judge(ceiling(), action)
  if (first.verdict !== 'ask') return first.verdict === 'allow' ? null : first.why
  if (!answerIn) return 'nobody can be asked here'
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
  const dir = permissionsDir(workspace, mission)
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  onEvent({ type: 'permission', mission, id, why: first.why, ...redact(action) })
  const answer = join(dir, `${id}.json`)
  for (const end = Date.now() + answerIn; Date.now() < end && !signal?.aborted;) {
    if (existsSync(answer)) {
      let allow = false
      try { allow = JSON.parse(readFileSync(answer, 'utf8')).allow === true } catch { await new Promise(r => setTimeout(r, 100)); continue }
      if (!allow) return 'you refused it'
      const now = judge(ceiling(), action)
      return now.verdict === 'deny' ? now.why : null
    }
    await new Promise(r => setTimeout(r, 200))
  }
  return 'it was not approved in time'
}

/** The person's answer to a question of `permit`. */
export function answerPermission(workspace, mission, id, allow) {
  if (!/^[a-z0-9-]{1,40}$/i.test(String(id)) || !/^[a-z0-9-]{1,60}$/i.test(String(mission))) throw new Error('permission: invalid identifier')
  const dir = permissionsDir(workspace, mission)
  if (!existsSync(dir)) throw new Error('permission: nothing waits for an answer')
  const tmp = join(dir, `${id}.tmp`)
  writeFileSync(tmp, JSON.stringify({ allow: allow === true }), { mode: 0o600 })
  renameSync(tmp, join(dir, `${id}.json`))
  return { answered: id }
}

/** Why the mission's calls stopped (a time limit, a client that failed), kept so that it can still be said once the run is over. */
const haltFile = (workspace, mission) => join(stateDir(workspace), 'runs', mission, 'halted.json')
function haltOf(workspace, mission) {
  try { return String(JSON.parse(readFileSync(haltFile(workspace, mission), 'utf8')).why) } catch { return null }
}

/** The last thing the journal says about why a task did not go through, or null. */
function obstacle(events, task) {
  const last = events.findLast(e => e.payload.task === task && ['task.delivered', 'task.blocked', 'task.refused', 'task.unplaceable', 'task.unverifiable', 'user.notified'].includes(e.type))
  if (!last || last.type === 'task.delivered') return null
  const { reason, evidence } = last.payload
  return String(reason ?? (Array.isArray(evidence) ? evidence.join(' ') : '')).slice(0, 500) || null
}

/** The files the calls of a task really wrote, whether or not the task was delivered. */
const writtenFor = (view, events, task) => [...new Set(events.filter(e => e.type === 'changes.recorded' && view.activations.find(a => a.id === e.payload.activation)?.task === task)
  .flatMap(e => [...e.payload.changes?.created ?? [], ...e.payload.changes?.modified ?? []]))]

const ASKED = { shell: 'run commands', search: 'search the project' }

/** Why no access this mission recorded can take this task on, in words for the person, or null. Nothing is guessed: it is read from the task and the accesses. */
function blockedBy(resources, task) {
  if (!['ready', 'waiting'].includes(task.state) || !resources.length) return null
  const need = task.requirements ?? {}
  const usable = resources.map(commonTools)
  const why = !CODEX_TOOLS_OFFERED && resources.some(r => r.adapter === 'codex') ? ` ${CODEX_TOOLS_CLOSED}` : ''
  if (!usable.length) return `No access this mission was started with can be used in this version. Your history and files are kept: send the request again in this conversation to start a new mission.${why}`
  if (usable.some(r => (need.capabilities ?? []).every(c => r.capabilities.includes(c)) && !missingOperations(need.operations ?? [], r).length)) return null
  const missing = [...new Set(usable.flatMap(r => missingOperations(need.operations ?? [], r)))]
  if (!missing.length && !(need.capabilities ?? []).includes('tools')) return null
  return `Blocked: this task needs to ${missing.map(o => ASKED[o] ?? o).join(' and ') || "use a client's own tools"}, which Managed does not offer. There MYRMIND reads the files the model names, writes within the task's limits and runs one check. Send a request that does not need it.${why}`
}

/** What a person needs to see of a mission, from the engine alone. */
export function describe(workspace, mission, engine = open(workspace)) {
  const view = engine.view(mission)
  if (!view) return null
  const events = engine.events().filter(e => e.mission === mission)
  const asked = task => engine.db.prepare("SELECT content FROM messages WHERE mission = ? AND task = ? AND intent = 'REQUEST' AND recipient = 'user' ORDER BY seq DESC LIMIT 1").get(mission, task)?.content ?? null
  return {
    mission, mode: view.mode, objective: view.objective, status: view.status ?? null,
    // Why the mission was left open by the engine itself (nobody acted for as long as its policy was ready to wait), when that is the last thing that happened to it.
    suspended: suspension(events, view.status),
    // Four things kept apart: the work was DELIVERED; the engine ran the agent's check on a copy (INTERNAL validation, with its evidence); an
    // EXTERNAL evaluation (a bench, a reviewer) is never the engine's; and a person ACCEPTS or not. A delivered, internally checked task that awaits
    // the person is not unfinished work.
    tasks: view.tasks.map(t => ({ id: t.id, title: t.title, state: t.state, revision: t.revision, producer: t.producer, writeSet: t.writeSet,
      delivery: { delivered: ['review', 'done'].includes(t.state) || !!t.result?.artifacts?.length, internalChecks: checksOf(t.result), internalValidation: validationOf(t), proof: proofOf(t, events), accepted: t.state === 'done', awaitingPerson: t.state === 'review' },
      why: t.state === 'done' ? null : obstacle(events, t.id), files: writtenFor(view, events, t.id),
      report: t.result?.report ?? null, blocked: ['SUCCESS', 'CANCELLED'].includes(view.status) ? null : blockedBy(view.params.resources ?? [], t), artifacts: t.result?.artifacts ?? [], question: t.state === 'waiting' ? asked(t.id) : null,
      notice: t.state === 'waiting' ? events.findLast(e => e.type === 'user.notified' && e.payload.task === t.id)?.payload.reason ?? null : null })),
    ...monitor(engine, view, events),
    claims: engine.db.prepare('SELECT id, revision, kind, scope, status, text, conditions FROM claims WHERE mission = ? OR scope = ? ORDER BY seq').all(mission, 'project').map(c => ({
      id: c.id, kind: c.kind, scope: c.scope, status: c.status, text: readable({ kind: String(c.kind), text: String(c.text), conditions: JSON.parse(String(c.conditions)) }).text,
      evidence: engine.db.prepare('SELECT id, type, ref, author, judged FROM evidence WHERE claim = ? AND revision = ? ORDER BY id').all(c.id, c.revision).map(e => ({ ...e, extent: extentOf(e) })) })),
    measures: report(events),
    approval: approvalOf(workspace, mission),
    stopped: view.status === 'SUCCESS' ? null : haltOf(workspace, mission),
  }
}

/** What a person follows while it runs, from the engine alone: agents and what they hold, what they said to each other, what
 *  each call cost, how the work was routed and organised. The same shape for every mode; `organisation` is what is specific. */
function monitor(engine, view, events) {
  const db = engine.db
  const mission = view.mission
  const now = view.activations.filter(a => ['running', 'unknown'].includes(a.state))
  const parse = text => { try { return JSON.parse(String(text)) } catch { return null } }
  const { spent, reserved, limit } = ledger(view)
  const routed = new Map(events.filter(e => e.type === 'routing.decided').map(e => [e.payload.activation, e.payload]))
  const decisions = events.filter(e => e.type === 'decision.recorded').map(e => ({ task: e.payload.task, question: e.payload.question, selected: e.payload.selected, options: e.payload.options, dissent: e.payload.dissent, debated: e.payload.debated }))
  const notes = events.filter(e => e.type === 'plan.noted' || e.type === 'directive.refused').map(e => e.type === 'plan.noted'
    ? { kind: e.payload.kind, task: e.payload.task, text: e.payload.reason } : { kind: 'refused', task: null, text: `${e.payload.why} (${e.payload.directive?.op ?? '?'})` })
  const awake = view.agents.filter(a => !['dormant', 'archived'].includes(a.state))
  return {
    agents: view.agents.map(a => ({ id: a.id, role: a.role, state: a.state, parent: a.parent, position: a.profile?.position ?? a.profile?.baseline ?? null,
      model: a.profile?.model ?? null, competencies: a.profile?.competencies ?? null, scope: a.profile?.mandate?.scope ?? null,
      doing: now.filter(x => x.agent === a.id).map(x => `${x.action}${x.task ? ` ${x.task}` : ''}`).join(', ') || null,
      holds: view.tasks.filter(t => t.lease?.agent === a.id || (view.mode === 'squad' && t.assignee === a.id && !['done', 'cancelled', 'failed'].includes(t.state))).map(t => t.id),
      calls: view.activations.filter(x => x.agent === a.id && x.kind !== 'deterministic').length })),
    messages: db.prepare('SELECT id, thread, sender, recipient, intent, content, task, expired FROM messages WHERE mission = ? ORDER BY seq DESC LIMIT 80').all(mission).reverse()
      .map(m => ({ id: m.id, thread: m.thread, from: m.sender, to: m.recipient, intent: m.intent, content: m.content, task: m.task, expired: !!m.expired })),
    // What each agent used, by resource, over the whole mission (the table below shows only the last calls).
    usage: (() => {
      /** @type {Record<string, Record<string, {in: number, cached: number, written: number, out: number, calls: number, started: number | null, ended: number | null}>>} */
      const by = {}
      for (const a of view.activations) {
        if (a.kind === 'deterministic') continue
        const row = ((by[a.agent] ??= {})[a.model] ??= { in: 0, cached: 0, written: 0, out: 0, calls: 0, started: null, ended: null })
        row.in += Number(a.usage?.input ?? 0); row.cached += Number(a.usage?.cacheRead ?? 0); row.written += Number(a.usage?.cacheWrite ?? 0); row.out += Number(a.usage?.output ?? 0); row.calls++
        if (Number.isFinite(a.started)) row.started = Math.min(row.started ?? a.started, a.started)
        if (a.ended) row.ended = Math.max(row.ended ?? 0, Number(a.ended))
      }
      return by
    })(),
    activations: view.activations.slice(-60).map(a => ({ id: a.id, agent: a.agent, task: a.task, action: a.action, resource: a.model, state: a.state, charged: a.charged, measured: !!a.measured,
      at: Number.isFinite(a.started) ? new Date(a.started).toISOString() : null, input: a.usage?.input ?? null, cached: a.usage?.cacheRead ?? null, written: a.usage?.cacheWrite ?? null, output: a.usage?.output ?? null,
      ms: a.ended ? Number(a.ended) - Number(a.started) : null, routed: routed.get(a.id) ? { policy: routed.get(a.id).policy, reason: String(routed.get(a.id).reason ?? '').slice(0, 160) } : null })),
    budget: { limit, spent, reserved, calls: view.activations.filter(a => a.kind !== 'deterministic').length, maxModelCalls: view.budget.maxModelCalls ?? null, maxConcurrent: view.budget.maxConcurrent, running: now.length },
    organisation: view.mode === 'squad' ? { kind: 'team', decisions, notes, members: view.agents.filter(a => a.role === 'member').length }
      : view.mode === 'hive' ? { kind: 'hive', awake: awake.length, dormant: view.agents.filter(a => a.state === 'dormant').length, target: parse(JSON.stringify(db.prepare('SELECT target FROM population WHERE mission = ?').get(mission) ?? null))?.target ?? null,
        signals: db.prepare('SELECT node, channel, value FROM signals WHERE mission = ? ORDER BY value DESC LIMIT 12').all(mission), notes, intents: events.filter(e => e.type === 'intent.chosen').length }
        : view.mode === 'subagents' ? { kind: 'delegation', batches: view.batches.map(b => ({ id: b.id, state: b.state, tasks: b.tasks })), notes, workers: view.agents.filter(a => a.role === 'worker').length }
          : { kind: 'solo', notes },
  }
}

export const missions = (workspace, engine = null) => locate(workspace) || engine ? (engine ?? open(workspace)).db.prepare('SELECT mission, mode, objective, status FROM goals ORDER BY rowid DESC').all() : []

/**
 * Starts a mission, or takes an existing one up again. Returns when it ends or needs the user.
 * @param {{workspace: string, mission?: string, mode?: string, approval?: string, objective?: string, accesses: Access[], test?: string|null,
 *          clock?: {now(): number}, routing?: {policy?: string, fixed?: string}, sessions?: string, modality?: string, profile?: string, current?: () => string | null | undefined, answerIn?: number, unified?: boolean, adaptive?: Record<string, 'off' | 'observe' | 'on'>, cognition?: {team?: string, hive?: string, delegation?: string, maxSteers?: number, maxDecisions?: number}, delegation?: {timeValue?: number, setup?: number, direct?: boolean}, budget?: Partial<typeof DEFAULT_BUDGET>, onEvent?: (e: any) => void, signal?: AbortSignal}} options
 */
export async function runMissionUnguarded({ workspace, mission = `m${Date.now().toString(36)}`, mode, objective, accesses, test = null, routing, sessions, cognition, delegation, adaptive, modality = 'auto', approval, budget = {}, onEvent: show = () => {}, signal, clock, profile = 'autonomous', current = () => null, answerIn = 600000, unified = true }) {
  // What is shown while the mission runs and what it returns never carries a secret either.
  const onEvent = e => show(redact(e))
  if (!accesses?.length) throw new Error('no access to a model is declared')
  // The configuration of the project (shareable, never a credential) sits under what the caller asks for explicitly.
  const project = readConfig(stateDir(workspace))
  budget = { ...project.budget, ...budget }
  cognition = { ...project.cognition, ...cognition }
  delegation = { ...project.delegation, ...delegation }
  // The observation mode of the ADAPTIVE mechanisms: off unless the project or the caller says otherwise (see core/adaptive.mjs).
  const adaptiveModes = { ...project.adaptive, ...adaptive }
  routing = routing?.policy ? routing : project.routing
  sessions = sessions ?? project.sessions ?? 'hybrid'
  approval = String(approval ?? /** @type {any} */ (project).approval ?? 'costly')
  if (!['costly', 'always', 'never'].includes(approval)) throw new Error('approval: costly, always or never')
  if (modality === 'auto' && project.modality) modality = project.modality
  // Where Claude Code can not run, the other accesses go on without it.
  const unavailable = accesses.some(a => a.backend === 'claude') ? claudeUnavailable() : null
  if (unavailable) {
    const closed = accesses.filter(a => a.backend === 'claude')
    accesses = accesses.filter(a => a.backend !== 'claude')
    if (!accesses.length || (routing?.policy === 'fixed' && closed.some(a => a.id === routing.fixed))) throw new Error(unavailable)
    onEvent({ type: 'warning', text: `${closed.map(a => a.id).join(', ')}: ${unavailable}` })
  }
  // A Codex access declared with tools runs in Managed, which is narrower than what was asked, never wider (#61, provisional).
  const codex = accesses.filter(a => a.backend === 'codex')
  if (!CODEX_TOOLS_OFFERED && codex.length) {
    const narrowed = codex.filter(a => a.modalities?.some(m => m !== 'managed'))
    accesses = accesses.map(a => narrowed.includes(a) ? { ...a, modalities: ['managed'] } : a)
    if (narrowed.length) onEvent({ type: 'warning', text: `${narrowed.map(a => a.id).join(', ')}: ${CODEX_TOOLS_CLOSED}` })
  }
  // One way of executing (#149): MYRMIND acts, the model asks. What was chosen or declared before is read and said, never used.
  // `unified: false` is for the engine's own tests of the client-tool paths, kept until their removal is decided.
  if (unified) {
    const asked = modality !== 'auto' && modality !== 'managed' ? modality : null
    if (asked) onEvent({ type: 'warning', text: `the ${asked} modality is no longer offered: MYRMIND carries out every step` })
    accesses = accesses.map(a => ({ ...a, modalities: ['managed'] }))
  } else if (modality !== 'auto') {
    accesses = accesses.filter(a => (a.modalities ?? ['managed']).includes(modality)).map(a => ({ ...a, modalities: [modality] }))
    if (!accesses.length) throw new Error(!CODEX_TOOLS_OFFERED && codex.length ? `${CODEX_TOOLS_CLOSED} To go on, set the kind of access to Automatic or Managed.` : `no declared access offers the ${modality} modality`)
  }
  const backends = Object.fromEntries(accesses.map(a => {
    const make = BACKENDS[a.backend]
    if (!make) throw new Error(`unknown backend: ${a.backend}`)
    // The clients that keep sessions keep them in the project, with the mission's other traces.
    return [a.id, make(/** @type {any} */ ({ homeDir: join(clientsDir(projectId(workspace)), a.id), ...a }))]
  }))
  if (narrowest(profile, current()) === 'plan') test = null   // nothing runs under Plan
  if (test && !confined()) throw new Error('tests run only inside the Linux sandbox (bubblewrap): remove the test command to validate yourself')
  const engine = open(workspace, clock)
  try {
    const must = (author, type, payload) => {
      const r = engine.execute({ key: `${mission}:${type}:${engine.lastSeq()}`, type, mission, author, payload })
      if (!r.ok) throw new Error(`${type}: ${r.why}`)
    }
    const resources = expand(registryOf(accesses))
    if (!engine.view(mission)) {
      if (!MODES.includes(String(mode))) throw new Error(`unknown mode: ${mode}`)
      // Without a test, the user judges a solo delivery: an agent reading its own work proves nothing.
      must('user', 'mission.create', { mode, objective, criteria: [{ id: 'goal' }], budget: { ...DEFAULT_BUDGET, ...budget },
        params: { resources, workspace: true, profile: narrowest(profile, current()), journalFormat: JOURNAL_FORMAT, sessions, wiki: true, ...(routing ? { routing } : {}), cognition: { team: 'adaptive', hive: 'adaptive', delegation: 'adaptive', ...cognition }, ...(delegation ? { delegation } : {}), ...(Object.keys(adaptiveModes).length ? { adaptive: adaptiveModes } : {}), weights: { input: 1, cacheRead: 0.1, cacheWrite: 1, output: 5 }, test } })
    }
    const view = () => /** @type {NonNullable<ReturnType<typeof engine.view>>} */ (engine.view(mission))
    if (view().status) return { ...describe(workspace, mission, engine), halted: null }
    // The ceiling of the mission: what it was started with, narrowed by what the conversation allows now. Never widened by a resumption.
    const ceiling = () => narrowest(view().params.profile, profile, current())
    test = ceiling() === 'plan' ? null : view().params.test ?? test

    const record = (name, value) => { const dir = join(stateDir(workspace), 'runs', mission); mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, name), scrub(String(value))) }
    const sessionFile = join(stateDir(workspace), 'sessions.json')
    if (existsSync(sessionFile)) try { chmodSync(sessionFile, 0o600) } catch {} // a file left readable by others is made private as it is read
    const loaded = new Map(existsSync(sessionFile) ? Object.entries(JSON.parse(readFileSync(sessionFile, 'utf8'))) : [])
    // A session that holds a secret is not usable in this run either: it is left out as it is read.
    const sessions_ = new Map(Object.entries(keepSessions(loaded).kept))
    const adapter = createAgentAdapter({ workspace, backends, test, permit: action => permit({ workspace, mission, action, ceiling, onEvent, answerIn, signal }), backup: join(stateDir(workspace), 'backup', mission), backupRisk: { dir: join(stateDir(workspace), 'backup-risk', mission) }, record, onEvent,
      skills, profiles, fallback: accesses.length > 1 && (routing?.policy ?? 'first') !== 'fixed', paidAfter: paidAfter(accesses), sessions: sessions_, saveSessions: () => {
        const { kept, dropped } = keepSessions(sessions_)
        if (dropped) onEvent({ type: 'warning', text: 'a session holds a secret: it is not saved and will not resume' })
        writeFileSync(sessionFile, JSON.stringify(kept), { mode: 0o600 })
        chmodSync(sessionFile, 0o600) // the mode of writeFileSync does not change a file that already exists
      } })
    // A mission may list a Claude access that is not there any more: it is not chosen, unless the same name is now another access.
    const gone = (view().params.resources ?? []).filter(r => r.adapter === 'claude' && !backends[r.group ?? r.id])
    for (const r of gone) adapter.state.exhausted.add(r.group ?? r.id)
    if (gone.length) onEvent({ type: 'warning', text: `this mission was started with ${[...new Set(gone.map(r => r.group ?? r.id))].join(', ')}, which can not be used now. If it can not go on, start a new mission.` })
    // Nor is a Codex variant with tools that a mission recorded: its Managed variant goes on.
    const armed = CODEX_TOOLS_OFFERED || unified ? [] : (view().params.resources ?? []).filter(r => r.adapter === 'codex' && r.modality !== 'managed')
    for (const r of armed) adapter.state.exhausted.add(r.id)
    if (armed.length) onEvent({ type: 'warning', text: `this mission was started with Hybrid or Native: ${CODEX_TOOLS_CLOSED}` })
    // Calls left in flight by a previous run have no process any more.
    for (const a of view().inFlight()) must('engine', 'activation.finish', { activation: a.id, outcome: 'ended', usage: null })

    const checks = { verifiability: test ? 'test' : view().mode === 'agent' || ceiling() === 'plan' ? 'none' : 'review' }
    const base = POLICIES[view().mode]({ model: resources[0].id, estimate: ESTIMATE })
    const withChecks = c => c.type === 'task.propose' ? { ...c, payload: { ...c.payload, requirements: { ...checks, ...c.payload.requirements } } } : c
    const policy = { ...base, propose: (v, e) => {
      const plan = base.propose(v, e)
      const activations = adapter.state.halted ? (plan.activations ?? []).filter(a => a.kind && !MODEL_KINDS.includes(a.kind)) : plan.activations
      return { ...plan, commands: (plan.commands ?? []).map(withChecks), activations }
    } }
    // Every task, wherever it comes from, carries the way it will be checked and covers the goal.
    const proxied = { ...engine, execute: command => engine.execute(command.type === 'task.propose'
      ? { ...command, payload: { criteria: ['goal'], ...command.payload, requirements: { ...checks, ...command.payload.requirements } } } : command) }
    const watched = { ...proxied, execute: command => {
      const r = proxied.execute(command)
      if (r.ok) for (const e of r.events ?? []) onEvent({ type: 'journal', event: e.type, payload: e.payload })
      return r
    } }
    const runtime = createRuntime({ engine: watched, adapter, mission, policy, shape: unified ? commonTools : undefined, capabilities: adapter.capabilities(), unavailable: () => adapter.state.exhausted, interrupted: () => signal?.aborted ? signal.reason === 'pause' ? 'paused' : 'stopped' : null, interactive: true, deadlineMs: 900000, fingerprint: path => { try { return snapshot(workspace).get(path) ?? null } catch { return null } } })
    const halt = () => { adapter.state.halted = signal?.reason === 'pause' ? 'paused' : 'stopped by the user'; adapter.cancelAll() }
    signal?.addEventListener('abort', halt)
    // A signal that was triggered before the mission started is not an event the listener will see: nothing is called.
    if (signal?.aborted) halt()

    if (!view().tasks.length && !signal?.aborted) {
      if (view().mode === 'agent') {
        // One unit of decision: the goal is its task, and it may split it itself.
        watched.execute({ key: `${mission}:goal`, type: 'task.propose', mission, author: 'engine', payload: { task: 'goal', title: view().objective, writeSet: ['./'] } })
      } else {
        for (const c of policy.propose(view(), watched).commands ?? []) watched.execute({ key: `${mission}:setup:${engine.lastSeq()}`, type: c.type, mission, author: c.author, payload: c.payload })
        const planner = view().agents[0]?.id
        if (!planner) throw new Error('no agent to plan with')
        const why = runtime.start({ agent: planner, action: 'organize', model: resources[0].id, estimate: ESTIMATE })
        if (why) throw new Error(why)
        let done = null
        while (!done) done = await adapter.next(Date.now() + 5000)
        runtime.settle(done)
        // A plan that could not be used leaves the whole goal as one task.
        if (!view().tasks.length && !adapter.state.halted) watched.execute({ key: `${mission}:goal`, type: 'task.propose', mission, author: 'engine', payload: { task: 'goal', title: view().objective, writeSet: ['./'] } })
      }
    }
    // The plan of a team or a hive is shown before it runs when it is large (or always, or never, as the person chose).
    const agents = view().agents.filter(a => a.role !== 'orchestrator')
    const large = Math.max(agents.length, view().tasks.length) >= LARGE_PLAN
    if (['squad', 'hive'].includes(view().mode) && view().tasks.length && !adapter.state.halted && !signal?.aborted && !view().status
      && (approval === 'always' || (approval === 'costly' && large)) && approvalOf(workspace, mission)?.state !== 'approved') {
      record('approval.json', JSON.stringify({ state: 'waiting', mode: view().mode, tasks: view().tasks.map(t => ({ id: t.id, title: t.title })),
        agents: agents.map(a => ({ id: a.id, post: a.profile?.position ?? a.role, model: a.profile?.model ?? null })), budget: view().budget.limit ?? null, maxModelCalls: view().budget.maxModelCalls ?? null }))
      return { ...describe(workspace, mission, engine), status: null, halted: 'waiting for your approval of the plan' }
    }
    const result = signal?.aborted && !view().tasks.length ? { status: 'SUSPENDED', cause: 'interrupted' } : view().tasks.length ? await runtime.drive() : { status: 'FAILED' }
    observeFiles(engine, workspace, mission)
    const why = adapter.state.halted && !signal?.aborted ? scrub(String(adapter.state.halted)) : null
    if (why) record('halted.json', JSON.stringify({ why })); else rmSync(haltFile(workspace, mission), { force: true })
    // A pause leaves the mission open, to be taken up again; a stop closes it.
    const paused = signal?.aborted && signal.reason === 'pause'
    if (signal?.aborted && !paused && !view().status) user(engine, mission)('mission.close', { status: 'CANCELLED' })
    return { ...describe(workspace, mission, engine), status: view().status ?? (paused ? 'PAUSED' : result.status), cause: paused || result.cause === 'interrupted' ? null : result.cause ?? null, halted: paused ? null : adapter.state.halted === null || adapter.state.halted === undefined ? adapter.state.halted : scrub(String(adapter.state.halted)) }
  } finally { engine.close() }
}

/** Runs a mission; what it throws never carries a secret. @param {Parameters<typeof runMissionUnguarded>[0]} options */
export async function runMission(options) {
  // The data is held for the whole mission: it can not be moved from under it (issue #45).
  let release = () => {}
  try {
    const dir = stateDir(options.workspace)
    release = hold(dir)
    if (stateDir(options.workspace) !== dir) throw new Error('the data of this project has just been moved: start again')
    return await runMissionUnguarded(options)
  } catch (error) {
    // An error returned to the caller can carry a secret as well (a provider echoing the key): the message is scrubbed, the kind of error is kept.
    if (error instanceof Error) { error.message = scrub(error.message); if (error.stack) error.stack = scrub(error.stack) }
    throw error
  } finally { release() }
}

/** What the engine can establish alone: a file an assertion declares, read as it is now. The same fingerprint is evidence the
 *  engine attaches itself (no judge needed); another one means the assertion no longer describes the file. */
export function observeFiles(engine, workspace, mission) {
  const now = snapshot(workspace)
  const claims = allClaims(engine.db).filter(c => c.mission === mission && !c.rejected && !c.stale && c.files.length)
  for (const c of claims) {
    for (const f of c.files) {
      const hash = now.get(f.path)
      if (hash === undefined) continue
      if (hash !== f.hash) continue
      // Only what the assertion quotes (between backticks or double quotes) and the file really contains is observed.
      let content = ''
      try { content = readFileSync(join(workspace, f.path), 'utf8') } catch { continue }
      const quotes = [...String(c.text).matchAll(/`([^`\n]{3,200})`|"([^"\n]{3,200})"/g)].map(m => m[1] ?? m[2]).filter(q => content.includes(q))
      const all = [...String(c.text).matchAll(/`([^`\n]{3,200})`|"([^"\n]{3,200})"/g)].length
      // The sentence must say no more than that the file contains what it quotes: an observation verb, a short remainder,
      // no reasoning around it. Anything else is an interpretation, which a judge (not a fingerprint) has to support.
      const rest = String(c.text).replace(/`[^`\n]{3,200}`|"[^"\n]{3,200}"/g, ' ').trim()
      const plain = /\b(contains?|defines?|declares?|exports?|includes?|imports?|has|sets?|calls?)\b/i.test(rest) && rest.split(/\s+/).length <= 14 && !/\b(therefore|because|so|thus|hence|robust|correct|safe|works?|handles?|should|must|better|bug|fix)/i.test(rest)
      if (plain && quotes.length && quotes.length === all) engine.execute({ key: `observe:${c.id}:${c.revision}:${f.path}:${hash}`, type: 'file.observe', mission, author: 'engine', payload: { claim: c.id, path: f.path, hash, quotes } })
    }
  }
  const changed = [...now].filter(([path, hash]) => claims.some(c => c.files.some(f => f.path === path && f.hash !== hash))).map(([path, hash]) => ({ path, hash }))
  if (changed.length) engine.execute({ key: `observe:changed:${engine.lastSeq()}`, type: 'files.changed', mission, author: 'engine', payload: { files: changed } })
}

/** The user's decisions. After one of them, runMission takes the mission up again. */
export function decide(workspace, mission, { action, task, note = '' }) {
  // Approving the plan of a team or a hive lets it run; refusing it is a stop.
  if (action === 'approve') {
    const waiting = approvalOf(workspace, mission)
    if (!waiting) throw new Error('nothing waits for approval')
    writeFileSync(approvalFile(workspace, mission), JSON.stringify({ ...waiting, state: 'approved' }))
    const engine = open(workspace)
    try { return describe(workspace, mission, engine) } finally { engine.close() }
  }
  const engine = open(workspace)
  try {
    const run = user(engine, mission)
    const t = engine.view(mission)?.task(task)
    if (action !== 'stop' && action !== 'judge' && !t) throw new Error(`unknown task: ${task}`)
    const r = action === 'accept' || action === 'refuse'
      ? run('task.verdict', { task, revision: t?.revision, method: 'user', verdict: action === 'accept' ? 'pass' : 'fail', evidence: [note || `the user ${action}s`], artifacts: t?.result?.artifacts })
      : action === 'answer' ? run('task.answer', { task, content: note })
        : action === 'reopen' ? run('task.reopen', { task, resolution: 'arbitrated', evidence: [note], note })
          : action === 'judge' ? run('evidence.judge', { evidence: task, verdict: note })
          : action === 'stop' ? run('mission.close', { status: 'CANCELLED' }) : null
    if (!r) throw new Error(`unknown decision: ${action}`)
    if (!r.ok) throw new Error(r.why)
    return describe(workspace, mission, engine)
  } finally { engine.close() }
}
