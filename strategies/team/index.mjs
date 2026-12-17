// The team strategy (phase 6): an orchestrator holds organisational authority (posts, mandates, assignment, transfer,
// arbitration); members act inside their mandate and talk to each other. It plans, it does not produce.
import { route } from '../../core/router.mjs'
import { MODEL_KINDS } from '../../core/state.mjs'
import { toMessage } from '../../core/social.mjs'
import { ineligibility, level, meets, required, score } from '../../core/competency.mjs'
import { post, preferred, appraise, PROJECT_WEIGHTS, CRITERIA } from './posts.mjs'
import { eligibility } from '../../core/router.mjs'
import { MAX_EXECUTORS, teamDirectives, vocabulary, decisionCommand } from '../directives.mjs'

export { MAX_EXECUTORS }

/** Whether the orchestrator is asked to decide, rather than only the rules: 'rules' (never), 'adaptive' (when it matters), 'always'. */
const cognition = view => view.params.cognition?.team ?? 'rules'
const MAX_STEERS = 4
const orch = (type, payload) => ({ type, author: 'orch', payload })
const over = t => ['done', 'failed', 'cancelled'].includes(t.state)

export const team = params => ({
  proposer: () => 'orch',
  /** What a model may order, checked by meaning and turned into commands the engine judges as any other. */
  directives: (view, a, list, db) => teamDirectives(view, a, list, db),
  vocabulary: (view, action) => cognition(view) !== 'rules' && ['organize', 'steer'].includes(action) ? vocabulary('squad', action) : null,
  propose(view, engine) {
    const { db } = engine
    if (!view.agents.length) return { commands: [{ type: 'agent.create', author: 'engine', payload: { agent: 'orch', role: 'orchestrator' } }] }
    const members = view.agents.filter(a => a.role === 'member' && a.state !== 'archived')
    const commands = []
    const activations = []
    const busy = new Set(view.modelCalls().map(a => a.agent))
    const thread = name => db.prepare('SELECT * FROM messages WHERE mission = ? AND thread = ? ORDER BY seq').all(view.mission, name).map(toMessage)
    const modelFor = (task, agent) => {
      if (!view.params.resources) return params.model
      // A reinforcement the orchestrator chose holds while it fits the task; else the router chooses.
      const chosen = agent?.profile?.model && view.params.resources.find(r => r.id === agent.profile.model)
      if (chosen && !eligibility(task?.requirements ?? {}, chosen, view.params.constraints)) return chosen.id
      return route(task?.requirements ?? {}, view.params.resources, view.params.constraints).resource
    }
    const call = (agent, action, task, extra = {}) => {
      const model = modelFor(task, view.agent(agent))
      if (!model || busy.has(agent) || busy.size >= view.budget.maxConcurrent) return false
      busy.add(agent)
      activations.push({ agent, task: task?.id, action, model, estimate: params.estimate, ...extra })
      return true
    }
    const planned = () => { const all = [...new Set(view.tasks.flatMap(t => t.writeSet))]; return all.length ? all : undefined }
    const recruit = needs => {
      const name = `member-${view.agents.filter(a => a.role === 'member').length + 1}`
      commands.push(orch('agent.create', { agent: name, role: 'member', parent: 'orch', profile: post(needs, view.agents.length - 1, planned()) }))
    }

    const leaving = new Set() // posts given up in this plan

    // The orchestrator is asked to decide where the rules would only apply a template: when the need is not covered, when a
    // task keeps being refused, when a trade-off must be arbitrated. Once per situation, a bounded number of times, and
    // while it answers the rules leave that situation alone.
    const steered = key => db.prepare("SELECT state FROM activations WHERE mission = ? AND action = 'steer' AND follow LIKE ?").all(view.mission, `%"thread":"${key}"%`)
    const steers = () => Number(db.prepare("SELECT COUNT(*) AS n FROM activations WHERE mission = ? AND action = 'steer'").get(view.mission)?.n)
    const steer = (key, why, task) => {
      if (cognition(view) === 'rules') return false
      const before = steered(key)
      if (before.length) return before.some(x => ['running', 'unknown'].includes(String(x.state)))
      if (steers() >= (view.params.cognition?.maxSteers ?? MAX_STEERS)) return false
      const tradeoff = task?.requirements?.tradeoff
      const brief = [`Situation: ${why}`, `Objective: ${view.objective}`,
        'Tasks:', ...view.tasks.map(t => `- ${t.id} [${t.state}] revision ${t.revision}, domain ${t.domain}, held by ${t.assignee ?? 'nobody'}: ${t.title}`),
        'Members:', ...members.map(a => `- ${a.id} (${a.state}) post ${a.profile?.position ?? '-'}, competencies ${JSON.stringify(a.profile?.competencies ?? {})}, model ${a.profile?.model ?? 'chosen by routing'}`),
        ...(tradeoff ? [`Trade-off on ${task.id}: ${tradeoff.question}`, `Options: ${JSON.stringify(tradeoff.options)}`, ...thread(`debate-${task.id}`).map(m => `${m.from} ${m.intent}: ${m.content}`)] : []),
        'Resources you may name:', ...(view.params.resources ?? []).map(r => `- ${r.id}${r.effort ? ` (effort ${r.effort})` : ''}`)].join('\n')
      return call('orch', 'steer', undefined, { thread: key, brief })
    }

    // The orchestrator plans once when the goal arrives (its cost is a parameter of the experiment).
    if (!view.activations.some(a => a.agent === 'orch') && !busy.has('orch')) call('orch', 'organize', undefined)

    for (const task of view.tasks) {
      if (over(task)) continue
      // What needs no model is run and checked by the engine: no post for it.
      if (!MODEL_KINDS.includes(task.kind)) {
        if (task.kind !== 'human' && task.state === 'ready') activations.push({ agent: 'engine', task: task.id, action: 'produce', kind: task.kind })
        if (task.state === 'review' && task.requirements.verifiability === 'test' && !view.inFlight().some(a => a.task === task.id)) activations.push({ agent: 'engine', task: task.id, action: 'verify', kind: 'deterministic' })
        continue
      }
      const tradeoff = task.requirements.tradeoff
      if (task.state === 'ready' && tradeoff && !db.prepare('SELECT 1 FROM decisions WHERE mission = ? AND task = ?').get(view.mission, task.id)) {
        deliberate(task, tradeoff)
        continue
      }
      if (task.state === 'ready') {
        const eligible = members.filter(a => !leaving.has(a.id) && !ineligibility(db, a, task))
        const owner = task.assignee && view.agent(task.assignee)
        if (!owner || ineligibility(db, owner, task)) {
          const best = eligible.filter(a => meets(db, a, task) && !busy.has(a.id) && !view.tasks.some(t => t.id !== task.id && t.assignee === a.id && !over(t)))
            .sort((a, b) => score(db, view, b, task) - score(db, view, a, task) || (a.id < b.id ? -1 : 1))[0]
          if (best) commands.push(orch('task.assign', { task: task.id, agent: best.id }))
          else if (members.length >= 2 && steer(`uncovered-${task.id}-${task.revision}`, `No free member meets what ${task.id} needs (${Object.keys(required(task)).join(', ')}).`, task)) continue
          // The need is not covered by a free member and there is room: a post is created. Else the best one allowed
          // takes it, its weakness counted in the score.
          else if (members.length < MAX_EXECUTORS && !commands.some(c => c.type === 'agent.create')) recruit(required(task))
          else if (eligible.length) commands.push(orch('task.assign', { task: task.id, agent: eligible.sort((a, b) => score(db, view, b, task) - score(db, view, a, task))[0].id }))
          else if (members.length >= MAX_EXECUTORS && !commands.some(c => c.type === 'agent.archive')) reorganise(task)
          continue
        }
        // Asking for help after a refusal; after two, the task goes to someone else.
        if (task.revision >= 3 && !view.inFlight().some(x => x.task === task.id) && steer(`stuck-${task.id}-${task.revision}`, `${task.id} was refused ${task.revision - 1} times by ${owner.id}.`, task)) continue
        if (task.revision >= 3 && !thread(`transfer-${task.id}`).length && !view.inFlight().some(x => x.task === task.id)) {
          const next = eligible.filter(a => a.id !== owner.id).sort((a, b) => score(db, view, b, task) - score(db, view, a, task))[0]
          if (next) {
            commands.push(orch('task.transfer', { task: task.id, agent: next.id, reason: 'two refusals' }))
            commands.push(orch('message.send', { to: next.id, intent: 'INFORM', thread: `transfer-${task.id}`, task: task.id, content: `Task ${task.id} is yours now; read the recorded failures.` }))
            continue
          }
        }
        const helpThread = `help-${task.id}-${task.revision}`
        if (view.params.messaging !== false && task.revision > 1 && !thread(helpThread).length) {
          const helper = members.filter(a => a.id !== owner.id).sort((a, b) => level(db, b, task.domain) - level(db, a, task.domain) || (a.id < b.id ? -1 : 1))[0]
          if (helper) commands.push({ type: 'message.send', author: owner.id, payload: { to: helper.id, intent: 'REQUEST', thread: helpThread, task: task.id, replyExpected: true, content: `Task ${task.id} was refused; advice wanted.` } })
        }
        // The repair waits for the advice it asked for, and for any call on the task to end.
        const said = thread(helpThread)
        if (said.some(m => m.intent === 'REQUEST') && !said.some(m => m.intent === 'INFORM')) continue
        if (view.inFlight().some(x => x.task === task.id)) continue
        call(owner.id, task.revision > 1 ? 'repair' : task.requirements.need === 'explore' ? 'explore' : 'produce', task)
      }
      if (task.state === 'review' && !view.inFlight().some(a => a.task === task.id)) {
        if (task.requirements.verifiability === 'test' && !task.peerReview) { activations.push({ agent: 'engine', task: task.id, action: 'verify', kind: 'deterministic' }); continue }
        // Never the producer: another member, the most competent free one; recruited if there is none.
        const reviewers = members.filter(a => a.id !== task.producer)
        const reviewer = reviewers.filter(a => !busy.has(a.id)).sort((a, b) => level(db, b, task.domain) - level(db, a, task.domain) || (a.id < b.id ? -1 : 1))[0]
        if (reviewer) call(reviewer.id, 'verify', task)
        else if (!reviewers.length && !commands.some(c => c.type === 'agent.create')) recruit({ quality: 0.85, [task.domain]: 0.6 })
      }
    }

    // Requests for help are answered by their recipient.
    for (const m of db.prepare("SELECT * FROM messages WHERE mission = ? AND intent = 'REQUEST' ORDER BY seq").all(view.mission).map(toMessage)) {
      const answered = thread(m.thread).some(r => r.from === m.to && r.seq > m.seq)
      const task = m.task ? view.task(m.task) : null
      if (!answered && view.agent(m.to) && task && !over(task)) call(m.to, 'reply', task, { thread: m.thread })
    }

    // Reorganisation: a member with nothing left to do leaves; its contributions stay.
    if (view.tasks.length && view.tasks.every(over)) for (const a of members) if (!busy.has(a.id)) commands.push(orch('agent.archive', { agent: a.id }))
    return { commands, activations }

    /** A full team that lacks a competence gives up a post with nothing left to do; with none, it waits, then warns. */
    function reorganise(task) {
      // Someone in a debate still open, or just given a task, is not idle.
      const debating = new Set(view.tasks.filter(t => !over(t) && !db.prepare('SELECT 1 FROM decisions WHERE mission = ? AND task = ?').get(view.mission, t.id))
        .flatMap(t => thread(`debate-${t.id}`).map(m => m.from)))
      const assigned = new Set(commands.filter(c => c.type === 'task.assign').map(c => c.payload.agent))
      const idle = members.find(a => !busy.has(a.id) && !debating.has(a.id) && !assigned.has(a.id) && !view.tasks.some(t => !over(t) && (t.assignee === a.id || t.lease?.agent === a.id)))
      if (idle) { leaving.add(idle.id); commands.push(orch('agent.archive', { agent: idle.id })) }
      else if (!view.inFlight().length && !thread(`escalation-${task.id}`).length) {
        commands.push(orch('message.send', { to: 'user', intent: 'WARN', thread: `escalation-${task.id}`, task: task.id, content: `No member is eligible for ${task.id} and no post can be freed.` }))
      }
    }

    /** Two members of different priorities give independent views, challenge each other once, then it is arbitrated. */
    function deliberate(task, tradeoff) {
      const name = `debate-${task.id}`
      if (view.params.debate === false) { decide(task, tradeoff, [], null); return }
      const said = thread(name)
      // Who already speaks stays in the debate, even if a later recruit would have made a sharper pair.
      const speaking = new Set([...said.map(m => m.from), ...view.inFlight().filter(x => x.task === task.id).map(x => x.agent)])
      const first = members.find(a => speaking.has(a.id)) ?? members[0]
      const second = members.find(a => a !== first && speaking.has(a.id))
        ?? members.find(a => a !== first && a.profile.temperament !== first.profile.temperament) ?? members.find(a => a !== first)
      if (!second) { if (!commands.some(c => c.type === 'agent.create')) recruit(required(task)); return }
      const pair = [first, second]
      const views = pair.map(a => preferred(tradeoff.options, a.profile.priorities))
      const speak = (agent, intent, content, to = 'orch') => call(agent.id, 'discuss', task,
        { then: { type: 'message.send', payload: { to, intent, thread: name, task: task.id, content } } })
      for (const [i, agent] of pair.entries()) {
        if (!said.some(m => m.from === agent.id && m.intent === 'PROPOSE')) speak(agent, 'PROPOSE', `${views[i]}: it serves ${agent.profile.temperament} priorities best.`)
      }
      if (said.filter(m => m.intent === 'PROPOSE').length < 2) return
      if (views[0] !== views[1]) {
        for (const [i, agent] of pair.entries()) if (!said.some(m => m.from === agent.id && m.intent === 'CHALLENGE')) speak(agent, 'CHALLENGE', `Against ${views[1 - i]}: weigh ${agent.profile.temperament} criteria.`)
        if (said.filter(m => m.intent === 'CHALLENGE').length < 2) return
      }
      if (view.inFlight().some(x => x.task === task.id)) return // someone is still speaking
      decide(task, tradeoff, said, views[0] !== views[1] ? pair : null)
      if (said.length) commands.push({ type: 'thread.close', author: 'engine', payload: { thread: name, outcome: 'resolved' } })
    }

    /** Project weights, not the loudest voice; the losing view is kept as dissent. */
    function decide(task, tradeoff, said, pair) {
      if (steer(`arbitrate-${task.id}`, `The members gave their views on ${task.id}; the choice is yours.`, task)) return
      const selected = preferred(tradeoff.options, PROJECT_WEIGHTS)
      const dissent = pair?.filter(a => preferred(tradeoff.options, a.profile.priorities) !== selected).map(a => `${a.id} preferred ${preferred(tradeoff.options, a.profile.priorities)}`) ?? []
      commands.push(decisionCommand('orch', task, tradeoff, selected, { dissent, evidence: said.length ? said.map(m => m.id) : [`appraisal:${appraise(tradeoff.options[selected], PROJECT_WEIGHTS).toFixed(3)}`], debated: said.length > 0 }))
    }
  },
})
