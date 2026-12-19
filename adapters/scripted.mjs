// Fictitious agents. Success follows logistic(a + b·skill − c·difficulty + d·knowledge) (hypothesis, H p.26).
// Every draw depends on (seed, task, revision, action) only: all modes face the same luck, and a run replays.
// The truth of an artefact is kept here, outside the engine: it is the hidden test of the experiment.
import { draw } from '../core/util.mjs'

export const DEFAULT_WORLD = {
  a: 0.5, b: 3, c: 1,
  // Hypotheses about knowledge and communication: all null unless an experiment sets them. None is a measured effect.
  d: 0, // success, per relevant claim read (five at most)
  repeatGain: 0, // success, when a recorded failure of this task is read
  reuseGain: 0, // success, when a recorded method is read
  misledPenalty: 0, // success lost, per wrong or outdated claim read
  helpGain: 0, // success, after a reply to a request for help
  contextSaving: 0, // share of the input tokens saved, per relevant claim read (five at most)
  debateGain: 0, // success, when the design choice behind the task was debated
  coordinationFactor: 0, // cost and time of an organisational call, relative to another call
  maintenanceTokens: 0, // input tokens charged for each claim a call adds
  skill: 0.5,
  detect: 0.9, // a wrong artefact is refused: the same for a self-check and for a review by another agent
  falseReject: 0,
  errorRate: 0, hangRate: 0,
  blockRate: 0, // a call says it can not go on until someone answers
  strayRate: 0, // a call writes outside the files of its task
  stuckRate: 0, // a repair hands in the same work again
  integrationFailRate: 0, // deliveries that pass alone and fail together
  input: 4000, output: 800, durationMs: 60000,
  usageKnown: true,
  /** Fictitious models: what differs from the numbers above, by resource id. */
  resources: {},
}

/** @param {{clock: {now(): number, advance(to: number): void}, seed: number, world?: Partial<typeof DEFAULT_WORLD>, problem?: any}} options
 *  problem: what only the experiment knows — {discoveries: {task: specs}, methods: {task: claim}, wrong: claim ids} */
export function createScripted({ clock, seed, world = {}, problem = {} }) {
  const w = { ...DEFAULT_WORLD, ...world }
  const running = new Map()
  const ended = new Set()
  const truth = new Map()

  function answer(call) {
    const u = salt => draw(seed, call.task ?? call.batch, call.revision, call.action, salt)
    const m = { skill: w.skill, inputFactor: 1, outputFactor: 1, durationFactor: 1, ...w.resources[call.model] }
    const noModel = call.kind && call.kind !== 'cognitive' && call.kind !== 'hybrid'
    const read = call.claims ?? []
    const relevant = Math.min(5, read.length)
    const learnt = call.action === 'produce' || call.action === 'explore' ? problem.methods?.[call.task] : undefined
    const usage = noModel || !w.usageKnown ? null
      : { input: Math.round(w.input * m.inputFactor * (0.5 + u('in')) * Math.max(0.1, 1 - w.contextSaving * relevant)) + (learnt ? w.maintenanceTokens : 0), cacheRead: 0, cacheWrite: 0, output: Math.round(w.output * m.outputFactor * (0.5 + u('out'))), reasoning: null, source: 'simulated' }
    let durationMs = Math.round(w.durationMs * m.durationFactor * (0.5 + u('duration')))
    if (call.action === 'organize') {
      durationMs = Math.round(durationMs * w.coordinationFactor)
      if (usage) { usage.input = Math.round(usage.input * w.coordinationFactor); usage.output = Math.round(usage.output * w.coordinationFactor) }
    }
    if (usage) usage.durationMs = durationMs
    if (u('hang') < w.hangRate) return { durationMs: Infinity, status: 'timeout', usage }
    if (u('error') < w.errorRate) return { durationMs, status: 'error', usage }
    const works = ['produce', 'repair', 'explore'].includes(call.action) && !noModel
    if (works && !call.advised && u('block') < w.blockRate) return { durationMs, status: 'ok', usage, output: { blocked: `blocked on ${call.task}: a precision is needed` } }
    if (call.action === 'integrate') return { durationMs, status: 'ok', usage, output: { verdict: u('integration') < w.integrationFailRate ? 'fail' : 'pass' } }
    if (call.action === 'verify') {
      const right = truth.get(call.result?.artifact) === true
      const pass = right ? u('reject') >= w.falseReject : u('detect') >= w.detect
      return { durationMs, status: 'ok', usage, output: { verdict: pass ? 'pass' : 'fail', evidence: [`check:${call.activation}`], ...pass ? {} : { origin: 'product', rationale: `scripted review of ${call.activation}: a defect of the deliverable` } } }
    }
    if (call.action === 'reply' || call.action === 'discuss' || call.action === 'organize' || call.action === 'consolidate') {
      return { durationMs, status: 'ok', usage, output: { text: `answer:${call.activation}` } }
    }
    const logit = w.a + w.b * m.skill - w.c * (call.difficulty ?? 1) + w.d * relevant
      + (read.some(c => c.kind === 'failure') ? w.repeatGain : 0) + (read.some(c => c.kind === 'method') ? w.reuseGain : 0)
      - w.misledPenalty * read.filter(c => (problem.wrong ?? []).includes(c.id)).length + (call.helped ? w.helpGain : 0) + (call.debated ? w.debateGain : 0)
    const artifact = `artifact:${call.activation}`
    const right = noModel || u('success') < 1 / (1 + Math.exp(-logit))
    truth.set(artifact, right)
    // The fingerprint stands for the content: a stuck repair repeats the one of the first attempt.
    const fingerprint = call.revision > 1 && draw(seed, call.task, 'stuck') < w.stuckRate ? `same:${call.task}` : artifact
    if (call.revision === 1 && draw(seed, call.task, 'stuck') < w.stuckRate) return { durationMs, status: 'ok', usage, output: { artifact, fingerprint: `same:${call.task}`, claims: [], discovered: [] } }
    const plan = right ? problem.plans?.[call.task] : undefined
    return { durationMs, status: 'ok', usage, output: { artifact, fingerprint, plan, claims: learnt ? [learnt] : [], discovered: right ? problem.discoveries?.[call.task] ?? [] : [] } }
  }

  const written = new Map()
  return {
    capabilities: () => ({ shell: false, toolList: true, writeConfinement: 'none', readConfinement: false, resume: true }),
    /** The files a call changed, as an observer of the workspace would report them. */
    observe: activation => written.get(activation) ?? null,
    start(call) {
      if (running.has(call.activation) || ended.has(call.activation)) throw new Error(`already started: ${call.activation}`)
      const { durationMs, ...rest } = answer(call)
      const files = (call.writeSet ?? []).map(p => p.endsWith('/') ? `${p}out` : p)
      if (draw(seed, call.task, call.revision, call.action, 'stray') < w.strayRate) files.push('elsewhere/stray')
      written.set(call.activation, { created: [], modified: ['produce', 'repair', 'explore'].includes(call.action) ? files : [], deleted: [], moved: [] })
      running.set(call.activation, { endsAt: clock.now() + durationMs, done: { activation: call.activation, ...rest } })
    },
    async next(until) {
      const first = [...running.values()].sort((x, y) => x.endsAt - y.endsAt || (x.done.activation < y.done.activation ? -1 : 1))[0]
      if (!first || first.endsAt > until) { clock.advance(until); return null }
      clock.advance(first.endsAt)
      running.delete(first.done.activation)
      ended.add(first.done.activation)
      return first.done
    },
    probe: activation => running.has(activation) ? 'running' : ended.has(activation) ? 'ended' : 'unknown',
    cancel: activation => { if (running.delete(activation)) ended.add(activation) },
    correct: artifact => truth.get(artifact) === true,
  }
}
