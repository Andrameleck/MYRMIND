// The hive strategy (phase 5): no queen, no orchestrator. Homeostasis sizes the population, each agent picks its own
// action, the engine only refuses what two agents can not both hold.
import { ledger } from '../../core/resources.mjs'
import { competence } from '../../core/agents.mjs'
import { overlap } from '../../core/tasks.mjs'
import { route } from '../../core/router.mjs'
import { MODEL_KINDS } from '../../core/state.mjs'
import { allClaims } from '../../core/knowledge.mjs'
import { toMessage } from '../../core/social.mjs'
import { draw } from '../../core/util.mjs'
import { choose, utility, activationProbability } from './agent.mjs'
import { hiveDirectives, vocabulary } from '../directives.mjs'
import { inbox } from '../../core/social.mjs'
import { perceive } from './signals.mjs'
import { evaluate, target } from './homeostasis.mjs'
import { profile, mostReceptive } from './profiles.mjs'

const EVALUATION_MS = 30000
/** Patience (issue #37): the risk of giving up on a mission that could still move, per period of inactivity; the longest a period may last; epochs of grace when no action is admissible at all. */
export const PATIENCE = { risk: 0.01, maxMs: 20 * 60000, grace: 3 }
const create = (agent, name, seed) => ({ type: 'agent.create', author: 'engine', payload: { agent, role: 'peer', profile: profile(name, seed) } })

/** Requests for help nobody answered yet. */
export const openRequests = (db, mission) => db.prepare("SELECT * FROM messages WHERE mission = ? AND intent = 'REQUEST' ORDER BY seq").all(mission).map(toMessage)
  .filter(m => !db.prepare('SELECT 1 FROM messages WHERE mission = ? AND thread = ? AND sender = ? AND seq > ?').get(mission, m.thread, m.to, m.seq))

/** Ambiguous: the two best candidates are this close in utility. Below it the agent's own rule is enough. */
export const AMBIGUOUS = 0.12
const MAX_DECISIONS = 6
const cognition = view => view.params.cognition?.hive ?? 'rules'

export const hive = params => ({
  directives: (view, a, list, db) => hiveDirectives(view, a, list, db),
  vocabulary: (view, action) => cognition(view) !== 'rules' && action === 'decide' ? vocabulary('hive', action) : null,
  propose(view, engine) {
    const { db, clock } = engine
    const now = clock.now()
    const finished = view.activations.filter(a => a.state !== 'running' && a.state !== 'unknown').length
    const epoch = `${finished}.${Math.floor(now / EVALUATION_MS)}`
    const open = view.tasks.filter(t => !['done', 'failed', 'cancelled', 'parked'].includes(t.state))

    // Start: one initial agent. When every criterion is met, one last validation of the whole objective.
    if (!view.agents.length) return { commands: [create('peer-1', 'generalist', view.seed)] }
    const met = view.criteria.every(c => !c.required || view.tasks.some(t => t.criteria.includes(c.id) && t.state === 'done') && view.tasks.every(t => !t.criteria.includes(c.id) || t.state === 'done'))
    // A last check of the whole objective is made when something deterministic exists to run: a command of the person, or a check the engine ran
    // on a delivery. With none, there is nothing to require: tasks keep the validation they were given, and no check is announced that could not be run.
    const checkable = !!view.params.test || view.tasks.some(t => t.result?.checks?.some(c => c.pass && !c.trivial)) || view.params.scripted === true
    if (met && !open.length && checkable && !view.task('final-check')) {
      return { commands: [{ type: 'task.propose', author: 'engine', payload: { task: 'final-check', title: 'Validate the whole objective', criteria: [], maxAttempts: 1, requirements: { kind: 'deterministic', verifiability: 'test', scope: 'mission', mandatory: true } } }] }
    }

    const awake = view.agents.filter(a => a.state !== 'dormant')
    const commands = []
    // Homeostasis, once per evaluation.
    const previous = db.prepare('SELECT * FROM population WHERE mission = ?').get(view.mission)
    if (previous?.epoch !== epoch) {
      const wanted = target(view, params.estimate)
      const { change, above, below } = evaluate(previous, wanted, awake.length)
      commands.push({ type: 'population.evaluate', author: 'engine', payload: { epoch, target: wanted, above, below } })
      if (change > 0) {
        // Wake, or create, a profile receptive to the strongest need.
        const need = view.tasks.some(t => t.state === 'review') ? 'verify' : view.tasks.some(t => t.state === 'ready' && t.requirements.need === 'explore') ? 'explore' : 'build'
        const asleep = view.agents.filter(a => a.state === 'dormant').sort((a, b) => a.profile.thresholds[need] - b.profile.thresholds[need])[0]
        commands.push(asleep ? { type: 'agent.wake', author: 'engine', payload: { agent: asleep.id } }
          : create(`peer-${view.agents.length + 1}`, mostReceptive(need), view.seed + view.agents.length))
      }
      if (change < 0) {
        const idle = [...awake].reverse().find(a => !view.inFlight().some(x => x.agent === a.id) && !view.tasks.some(t => t.lease?.agent === a.id))
        if (idle) commands.push({ type: 'agent.sleep', author: 'engine', payload: { agent: idle.id } })
      }
    }

    const activations = []
    // Checks a tool can make need no agent.
    for (const t of view.tasks) {
      if (t.state === 'review' && t.requirements.verifiability === 'test' && !t.peerReview && !view.inFlight().some(a => a.task === t.id)) activations.push({ agent: 'engine', task: t.id, action: 'verify', kind: 'deterministic' })
      if (t.state === 'ready' && !MODEL_KINDS.includes(t.kind) && t.kind !== 'human') activations.push({ agent: 'engine', task: t.id, action: 'produce', kind: t.kind })
    }

    // A producer whose work was refused asks a peer for help, once per revision.
    if (view.params.messaging !== false) {
      for (const t of view.tasks) {
        const producer = t.state === 'ready' && t.revision > 1 ? view.activations.find(a => a.task === t.id && a.action !== 'verify' && a.revision === t.revision - 1)?.agent : null
        const thread = `help-${t.id}-${t.revision}`
        const peer = producer && awake.some(a => a.id !== producer)
        if (peer && view.agent(producer) && !db.prepare('SELECT 1 FROM messages WHERE mission = ? AND thread = ?').get(view.mission, thread)) {
          commands.push({ type: 'message.send', author: producer, payload: { to: { domain: t.domain }, intent: 'REQUEST', thread, task: t.id, replyExpected: true, content: `Task ${t.id} was refused; advice wanted before retrying.` } })
        }
      }
    }

    // Each free agent chooses for itself, in a drawn order; what it takes leaves the view of the next.
    /** The last decision of this agent, if it is still the current one. */
    const intentOf = agent => {
      const row = db.prepare("SELECT payload FROM events WHERE mission = ? AND type = 'intent.chosen' AND author = ? ORDER BY seq DESC LIMIT 1").get(view.mission, agent.id)
      if (!row) return null
      const i = JSON.parse(String(row.payload))
      if (i.after !== view.activations.filter(a => a.agent === agent.id).length) return null
      return i.key === 'rest' && i.finished !== finished ? null : i
    }
    let decisions = Number(db.prepare("SELECT COUNT(*) AS n FROM activations WHERE mission = ? AND action = 'decide'").get(view.mission)?.n)
    const free = awake.filter(a => !view.modelCalls().some(x => x.agent === a.id))
      .sort((a, b) => draw(view.seed, 'order', epoch, a.id) - draw(view.seed, 'order', epoch, b.id))
    const taken = new Set()
    /** The agents that drew for themselves this epoch, with what they could have taken: what the patience below is sized on. */
    const drawn = []
    const files = []
    const requests = view.params.messaging !== false ? openRequests(db, view.mission) : []
    const disputes = allClaims(db).filter(c => c.status === 'disputed' && c.mission === view.mission)
    const { spent, reserved, limit } = ledger(view)
    let slots = view.budget.maxConcurrent - view.modelCalls().length
    for (const agent of free) {
      if (slots <= 0) break
      const candidates = []
      const add = (cls, action, task, signals) => {
        const routing = route(task?.requirements ?? {}, view.params.resources ?? [], view.params.constraints)
        const model = view.params.resources ? routing.resource : params.model
        if (!model) return
        const done = view.activations.some(a => a.agent === agent.id && a.task && view.task(a.task)?.domain === task?.domain)
        const fit = task ? competence(db, { agent: agent.id, model, domain: task.domain }) : 0.5
        candidates.push({ class: cls, action, task: task?.id, model, key: `${action}:${task?.id}`, signals, fit,
          cost: Math.min(1, params.estimate / Math.max(1, limit - spent - reserved)), risk: task?.critical ? 1 - fit : 0, novelty: done ? 0 : 1 })
      }
      for (const t of view.tasks) {
        if (taken.has(t.id) || !MODEL_KINDS.includes(t.kind)) continue
        const since = view.activations.filter(a => a.task === t.id && a.ended !== null).reduce((latest, a) => Math.max(latest, Number(a.ended)), 0)
        const signals = perceive(db, view.mission, t, now, since)
        if (t.state === 'ready' && !view.inFlight().some(a => a.task === t.id) && !files.some(f => overlap(f, t.writeSet))) {
          const exploring = t.requirements.need === 'explore'
          add(exploring ? 'explore' : 'build', t.revision > 1 ? 'repair' : exploring ? 'explore' : 'produce', t, signals)
        }
        if (t.state === 'review' && (t.requirements.verifiability !== 'test' || t.peerReview) && !view.inFlight().some(a => a.task === t.id)) {
          // Its producer checks a delivery only when no one else is awake and the task allows it.
          if (t.producer !== agent.id || (awake.length === 1 && !t.critical && !t.peerReview)) add('verify', 'verify', t, signals)
        }
      }
      for (const m of requests) if (m.to === agent.id && m.task && !taken.has(m.thread)) {
        const t = view.task(m.task)
        add('help', 'reply', t, { ...perceive(db, view.mission, t, now), activity: 0, uncertainty: 0.7 })
        if (candidates.at(-1)?.action === 'reply') candidates.at(-1).thread = m.thread
      }
      if (disputes.length && !taken.has('wiki')) add('wiki', 'consolidate', null, { maintenance: 0.6, opportunity: 0, urgency: 0, exploration: 0, uncertainty: 0, error: 0, activity: 0 })

      // What the agent decided for itself, with a model, holds until its next call (a rest, until something else has ended).
      const intent = intentOf(agent)
      if (intent?.key === 'rest') continue
      let chosen = intent && candidates.find(c => c.key === intent.key)
      if (!chosen && !intent && candidates.length && cognition(view) !== 'rules' && decisions < (view.params.cognition?.maxDecisions ?? MAX_DECISIONS)) {
        // The deterministic rule decides when it is clear; a model is asked when it is not, or when it was asked to always be.
        const ranked = candidates.map(c => ({ c, u: utility(agent.profile, c) })).sort((x, y) => y.u - x.u)
        const unclear = cognition(view) === 'always' || (ranked.length > 1 && ranked[0].u - ranked[1].u < AMBIGUOUS) || ranked.some(r => r.c.signals.uncertainty >= 0.7)
        // Once between two actions of this agent: a model that answers nothing usable does not hold it back for ever.
        const key = `decide-${agent.id}-${view.activations.filter(x => x.agent === agent.id && x.action !== 'decide').length}`
        if (unclear && !db.prepare("SELECT 1 FROM activations WHERE mission = ? AND action = 'decide' AND follow LIKE ?").get(view.mission, `%"thread":"${key}"%`)) {
          const brief = [`You are ${agent.id}, profile ${agent.profile.baseline}; response thresholds ${JSON.stringify(agent.profile.thresholds)}.`,
            `Objective: ${view.objective}`, `Awake peers: ${awake.length - 1}. Budget left: ${Math.floor(limit - spent - reserved)}.`,
            'Candidate actions (key, class, local signals, fit, utility by your own profile):',
            ...ranked.map(r => `- ${r.c.key} | ${r.c.class} | ${Object.entries(r.c.signals).filter(([, v]) => v > 0.05).map(([k, v]) => `${k} ${Number(v).toFixed(2)}`).join(', ')} | fit ${r.c.fit.toFixed(2)} | u ${r.u.toFixed(2)}`),
            ...inbox(db, view.mission, agent.id).map(m => `Message from ${m.from} (${m.intent}): ${m.content}`),
            'Tasks:', ...view.tasks.map(t => `- ${t.id} [${t.state}] ${t.title}`)].join('\n')
          slots--
          decisions++
          activations.push({ agent: agent.id, action: 'decide', model: ranked[0].c.model, estimate: params.estimate, thread: key, brief })
          continue
        }
      }
      if (!chosen) drawn.push(activationProbability(agent, candidates))
      chosen ??= choose(agent, candidates, view.seed, epoch)
      if (!chosen) continue
      slots--
      taken.add(chosen.action === 'reply' ? chosen.thread : chosen.task ?? 'wiki')
      if (chosen.task && chosen.action !== 'reply' && chosen.action !== 'verify') files.push(view.task(chosen.task).writeSet)
      activations.push({ agent: agent.id, task: chosen.task, action: chosen.action, model: chosen.model, estimate: params.estimate, ...(chosen.thread ? { thread: chosen.thread } : {}) })
    }
    // Work is open and nobody moved: not the end, time passes and the needs grow.
    // A task that waits for a person, or that nothing here can place or check, is not work that time will move: only a request to answer is.
    const waiting = open.some(t => t.state !== 'waiting') || openRequests(db, view.mission).length > 0
    // What the runtime may wait for, in what this policy knows and it does not: the next epoch is the next occasion to draw, and each epoch without an action spends
    // part of a budget of patience, -ln(1 - q) with q the probability that someone acts (agents draw independently), against -ln(risk). Nothing here calls a model.
    let patience
    if (waiting && !activations.length && !commands.length) {
      const q = 1 - drawn.reduce((rest, p) => rest * (1 - p), 1)
      const budget = -Math.log(PATIENCE.risk)
      const epochEnd = (Math.floor(now / EVALUATION_MS) + 1) * EVALUATION_MS
      // With no agent able to act, time can still move the mission: a lease that runs out frees its task, a request nobody answers expires and goes up to the person. Until the first of these, waiting is free and is not an absence.
      const due = [...open.flatMap(t => t.lease && t.lease.expires > now ? [t.lease.expires] : []), ...openRequests(db, view.mission).flatMap(m => m.replyExpected && !m.expired && m.expires > now ? [m.expires] : [])]
      const pending = q === 0 && due.length ? Math.min(...due) : null
      patience = { id: epoch, until: pending === null ? epochEnd : Math.min(epochEnd, pending), cost: q > 0 ? -Math.log(1 - Math.min(q, 1 - 1e-12)) : pending === null ? budget / PATIENCE.grace : 0, budget, maxMs: params.patience?.maxMs ?? PATIENCE.maxMs, structural: q === 0 && pending === null, probability: q }
    }
    return { commands, activations, waiting, ...patience ? { patience } : {} }
  },
})
