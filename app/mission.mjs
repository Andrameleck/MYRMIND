// A real mission on a project of the user: the one entry point of the new core for the command line and the extension.
// Everything is in <project>/.myrmind: one journal for all missions, so that established knowledge carries over.
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createEngine } from '../core/engine.mjs'
import { createRuntime } from '../core/runtime.mjs'
import { report } from '../core/measures.mjs'
import { expand } from '../core/registry.mjs'
import { MODEL_KINDS } from '../core/state.mjs'
import { MODES } from '../strategies/rules.mjs'
import { POLICIES } from '../strategies/index.mjs'
import { createAgentAdapter } from '../adapters/agent.mjs'
import { confined } from '../adapters/sandbox.mjs'
import { openaiBackend } from '../adapters/backends/openai.mjs'
import { codexBackend } from '../adapters/backends/codex.mjs'
import { claudeBackend } from '../adapters/backends/claude.mjs'
import { fakeBackend } from '../adapters/backends/fake.mjs'

const CLIENTS = ['codex', 'claude']
export const BACKENDS = { openai: openaiBackend, codex: codexBackend, claude: claudeBackend, fake: fakeBackend }
export const DEFAULT_BUDGET = { tokens: 200000, maxActivations: 60, maxConcurrent: 3, maxModelCalls: 20 }
const ESTIMATE = 8000

/**
 * @typedef {{id: string, backend: keyof typeof BACKENDS, model: string, effort?: string, kind?: string, provider?: string, contextWindow?: number,
 *            maxParallel?: number, price?: any, dataLeaves?: boolean} & Record<string, any>} Access
 * One way of reaching a model, as the user describes it. The first one that is admissible is used.
 */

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

export const stateDir = workspace => join(workspace, '.myrmind')
function open(workspace) {
  const dir = stateDir(workspace)
  mkdirSync(dir, { recursive: true })
  if (!existsSync(join(dir, '.gitignore'))) writeFileSync(join(dir, '.gitignore'), '*\n')
  return createEngine({ path: join(dir, 'core.sqlite') })
}

const user = (engine, mission) => (type, payload) => engine.execute({ key: `${mission}:user:${type}:${engine.lastSeq()}`, type, mission, author: 'user', payload })

/** What a person needs to see of a mission, from the engine alone. */
export function describe(workspace, mission, engine = open(workspace)) {
  const view = engine.view(mission)
  if (!view) return null
  const events = engine.events().filter(e => e.mission === mission)
  const asked = task => engine.db.prepare("SELECT content FROM messages WHERE mission = ? AND task = ? AND intent = 'REQUEST' AND recipient = 'user' ORDER BY seq DESC LIMIT 1").get(mission, task)?.content ?? null
  return {
    mission, mode: view.mode, objective: view.objective, status: view.status ?? null,
    tasks: view.tasks.map(t => ({ id: t.id, title: t.title, state: t.state, revision: t.revision, producer: t.producer, writeSet: t.writeSet,
      report: t.result?.report ?? null, artifacts: t.result?.artifacts ?? [], question: t.state === 'waiting' ? asked(t.id) : null,
      notice: t.state === 'waiting' ? events.findLast(e => e.type === 'user.notified' && e.payload.task === t.id)?.payload.reason ?? null : null })),
    agents: view.agents.map(a => ({ id: a.id, role: a.role, state: a.state })),
    claims: engine.db.prepare('SELECT id, kind, scope, status, text FROM claims WHERE mission = ? OR scope = ? ORDER BY seq').all(mission, 'project'),
    measures: report(events),
  }
}

export const missions = (workspace, engine = open(workspace)) => engine.db.prepare('SELECT mission, mode, objective, status FROM goals ORDER BY rowid DESC').all()

/**
 * Starts a mission, or takes an existing one up again. Returns when it ends or needs the user.
 * @param {{workspace: string, mission?: string, mode?: string, objective?: string, accesses: Access[], test?: string|null,
 *          routing?: {policy?: string, fixed?: string}, sessions?: string, budget?: Partial<typeof DEFAULT_BUDGET>, onEvent?: (e: any) => void, signal?: AbortSignal}} options
 */
export async function runMission({ workspace, mission = `m${Date.now().toString(36)}`, mode, objective, accesses, test = null, routing, sessions = 'hybrid', budget = {}, onEvent = () => {}, signal }) {
  if (!accesses?.length) throw new Error('no access to a model is declared')
  const backends = Object.fromEntries(accesses.map(a => {
    const make = BACKENDS[a.backend]
    if (!make) throw new Error(`unknown backend: ${a.backend}`)
    // The clients that keep sessions keep them in the project, with the mission's other traces.
    return [a.id, make(/** @type {any} */ ({ homeDir: join(stateDir(workspace), 'clients', a.id), ...a }))]
  }))
  if (test && !confined()) throw new Error('tests run only inside the Linux sandbox (bubblewrap): remove the test command to validate yourself')
  const engine = open(workspace)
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
        params: { resources, workspace: true, sessions, wiki: true, ...(routing ? { routing } : {}), weights: { input: 1, cacheRead: 0.1, cacheWrite: 1, output: 5 }, test } })
    }
    const view = () => /** @type {NonNullable<ReturnType<typeof engine.view>>} */ (engine.view(mission))
    if (view().status) return { ...describe(workspace, mission, engine), halted: null }
    test = view().params.test ?? test

    const record = (name, value) => { const dir = join(stateDir(workspace), 'runs', mission); mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, name), value) }
    const sessionFile = join(stateDir(workspace), 'sessions.json')
    const sessions_ = new Map(existsSync(sessionFile) ? Object.entries(JSON.parse(readFileSync(sessionFile, 'utf8'))) : [])
    const adapter = createAgentAdapter({ workspace, backends, test, backup: join(stateDir(workspace), 'backup', mission), record, onEvent,
      sessions: sessions_, saveSessions: () => writeFileSync(sessionFile, JSON.stringify(Object.fromEntries(sessions_))) })
    // Calls left in flight by a previous run have no process any more.
    for (const a of view().inFlight()) must('engine', 'activation.finish', { activation: a.id, outcome: 'ended', usage: null })

    const checks = { verifiability: test ? 'test' : view().mode === 'agent' ? 'none' : 'review' }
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
    const runtime = createRuntime({ engine: watched, adapter, mission, policy, capabilities: adapter.capabilities(), interactive: true, deadlineMs: 900000 })
    signal?.addEventListener('abort', () => {
      adapter.state.halted = 'stopped by the user'
      adapter.cancelAll()
    })

    if (!view().tasks.length) {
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
    const result = view().tasks.length ? await runtime.drive() : { status: 'FAILED' }
    if (signal?.aborted && !view().status) user(engine, mission)('mission.close', { status: 'CANCELLED' })
    return { ...describe(workspace, mission, engine), status: view().status ?? result.status, halted: adapter.state.halted }
  } finally { engine.close() }
}

/** The user's decisions. After one of them, runMission takes the mission up again. */
export function decide(workspace, mission, { action, task, note = '' }) {
  const engine = open(workspace)
  try {
    const run = user(engine, mission)
    const t = engine.view(mission)?.task(task)
    if (action !== 'stop' && !t) throw new Error(`unknown task: ${task}`)
    const r = action === 'accept' || action === 'refuse'
      ? run('task.verdict', { task, revision: t?.revision, method: 'user', verdict: action === 'accept' ? 'pass' : 'fail', evidence: [note || `the user ${action}s`], artifacts: t?.result?.artifacts })
      : action === 'answer' ? run('task.answer', { task, content: note })
        : action === 'reopen' ? run('task.reopen', { task, resolution: 'arbitrated', evidence: [note], note })
          : action === 'stop' ? run('mission.close', { status: 'CANCELLED' }) : null
    if (!r) throw new Error(`unknown decision: ${action}`)
    if (!r.ok) throw new Error(r.why)
    return describe(workspace, mission, engine)
  } finally { engine.close() }
}
