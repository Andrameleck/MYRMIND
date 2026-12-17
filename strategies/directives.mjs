// What a model may decide about the organisation, as directives. A model proposes; this file checks each directive against
// the state, by the meaning of its values (a task that exists, a member who may hold it, a model that is declared) and
// turns it into the commands the engine already knows. The engine then applies its own rules to those commands as to any
// other: a directive can not do what a command of the same author could not. Nothing here knows a provider.
import { eligibility } from '../core/router.mjs'
import { MODEL_KINDS } from '../core/state.mjs'
import { ineligibility } from '../core/competency.mjs'
import { post, CRITERIA } from './team/posts.mjs'

export const MAX_EXECUTORS = 4
export const MAX_DIRECTIVES = 10
export const TEAM_OPS = ['recruit', 'assign', 'transfer', 'reinforce', 'release', 'cancel', 'assist', 'arbitrate', 'message', 'finish']
export const HIVE_OPS = ['choose', 'rest', 'propose', 'ask', 'tell', 'sleep']

const over = t => ['done', 'failed', 'cancelled'].includes(t.state)
const word = v => typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(v)
const said = (v, n = 500) => String(v ?? '').trim().slice(0, n)

/** A decision of the orchestrator, recorded the way the rules record theirs. */
export function decisionCommand(author, task, tradeoff, selected, { evidence, dissent = [], debated = false, why = '' }) {
  return { type: 'decision.record', author, payload: {
    decision: `decision-${task.id}`, task: task.id, question: tradeoff.question, options: Object.keys(tradeoff.options), criteria: CRITERIA,
    constraints: [], selected, dissent, evidence, debated, reviewTrigger: 'a refused delivery or a new measurement', ...(why ? { why } : {}) } }
}

/** The resource ids a model may name: declared, and fit for any task of the mission's constraints. */
const usable = (view, id) => { const r = view.params.resources?.find(x => x.id === id); return !!r && !eligibility({}, r, view.params.constraints) }

/** The words of the vocabulary, for the prompt of a model. */
export function vocabulary(mode, action) {
  if (mode === 'squad') return [
    'Answer in "directives": a list of orders, each with "op" and only the fields that op needs (leave the others empty).',
    'recruit: domain (the competence the new member must have), model (optional resource id), text (why).',
    'assign: task, agent. transfer: task, agent, text (why). reinforce: agent, model (a resource id of those listed, stronger or cheaper), text.',
    'release: agent (a member with nothing left to do). cancel: task, text. assist: agent (who asks), to (who answers), task, text (the question).',
    'arbitrate: task, selected (one option of the trade-off), text (the reasons). message: to, text. finish: text (the objective is met: retire what is not needed).',
    'Order matters; at most ten. A member holds one task at a time; at most four members. Do not repeat what the rules already do: give orders only where you judge better.'].join('\n')
  if (mode === 'hive' && action === 'decide') return [
    'You are one agent of a colony: nobody gives you orders. Answer in "directives" (at most three), each with "op" and only the fields it needs.',
    'choose: selected (the key of one candidate action below). rest: nothing now. propose: task (new short id), text (title), files (what it may write), domain.',
    'ask: domain or to, task, text (a question to a peer). tell: domain or to, text (a message). sleep: you have nothing useful left to do.'].join('\n')
  return null
}

/**
 * @param {any} view @param {any} caller the activation that gave the directives @param {any[]} list @param {any} db
 * @returns {{commands: {type: string, author: string, payload: any}[], refused: {directive: any, why: string}[]}}
 */
export function teamDirectives(view, caller, list, db) {
  const commands = []
  const refused = []
  const boss = caller.agent
  const o = (type, payload, author = boss) => commands.push({ type, author, payload })
  // Members recruited earlier in the same list can already be named by the orders that follow.
  const fresh = []
  const members = () => [...view.agents.filter(a => a.role === 'member' && a.state !== 'archived'), ...fresh]
  const member = name => members().find(a => a.id === name)
  const task = name => view.task(name)
  let count = members().length
  let named = view.agents.filter(a => a.role === 'member').length
  const planned = () => { const all = [...new Set(view.tasks.flatMap(t => t.writeSet))]; return all.length ? all : undefined }
  const taken = new Set()
  for (const d of list.slice(0, MAX_DIRECTIVES)) {
    const no = why => refused.push({ directive: d, why })
    const t = d.task ? task(d.task) : null
    switch (d.op) {
      case 'recruit': {
        if (!word(d.domain)) { no('recruit: a domain is needed'); break }
        if (count >= MAX_EXECUTORS) { no(`recruit: ${MAX_EXECUTORS} members at most`); break }
        if (d.model && !usable(view, d.model)) { no(`recruit: ${d.model} is not a declared resource`); break }
        count++; named++
        const profile = { ...post({ [d.domain]: 0.9 }, view.agents.length + commands.length - 1, planned()), ...(d.model ? { model: d.model } : {}) }
        fresh.push({ id: `member-${named}`, role: 'member', state: 'available', profile })
        o('agent.create', { agent: `member-${named}`, role: 'member', parent: boss, profile })
        break
      }
      case 'assign': case 'transfer': {
        const a = member(d.agent)
        if (!t || over(t) || !MODEL_KINDS.includes(t.kind)) { no(`${d.op}: no such open task: ${d.task}`); break }
        if (!a) { no(`${d.op}: no such member: ${d.agent}`); break }
        const why = ineligibility(db, a, t)
        if (why) { no(`${d.op}: ${why}`); break }
        if (taken.has(a.id) || view.tasks.some(x => x.id !== t.id && !over(x) && x.assignee === a.id)) { no(`${d.op}: ${a.id} already holds a task`); break }
        taken.add(a.id)
        if (d.op === 'assign') o('task.assign', { task: t.id, agent: a.id })
        else { o('task.transfer', { task: t.id, agent: a.id, reason: said(d.text) || 'orchestrator decision' }); o('message.send', { to: a.id, intent: 'INFORM', thread: `transfer-${t.id}`, task: t.id, content: `Task ${t.id} is yours now.` }) }
        break
      }
      case 'reinforce': {
        const a = member(d.agent)
        if (!a) { no(`reinforce: no such member: ${d.agent}`); break }
        if (!usable(view, d.model)) { no(`reinforce: ${d.model} is not a declared resource`); break }
        o('mandate.set', { agent: a.id, scope: a.profile?.mandate?.scope ?? planned() ?? ['./'], model: d.model })
        break
      }
      case 'release': {
        if (!member(d.agent)) { no(`release: no such member: ${d.agent}`); break }
        o('agent.archive', { agent: d.agent })
        break
      }
      case 'cancel': {
        if (!t || over(t)) { no(`cancel: no such open task: ${d.task}`); break }
        o('task.cancel', { task: t.id, reason: said(d.text) || 'orchestrator decision' })
        break
      }
      case 'assist': {
        const from = member(d.agent); const to = member(d.to)
        if (!from || !to || from.id === to.id) { no('assist: two different members are needed'); break }
        if (!t || over(t)) { no(`assist: no such open task: ${d.task}`); break }
        if (!said(d.text)) { no('assist: say what is asked'); break }
        o('message.send', { to: to.id, intent: 'REQUEST', thread: `help-${t.id}-${caller.id}`, task: t.id, replyExpected: true, content: said(d.text, 600) }, from.id)
        break
      }
      case 'arbitrate': {
        const tradeoff = t?.requirements?.tradeoff
        if (!t || !tradeoff) { no(`arbitrate: no trade-off on ${d.task}`); break }
        if (!Object.keys(tradeoff.options).includes(d.selected)) { no(`arbitrate: ${d.selected} is not one of ${Object.keys(tradeoff.options).join(', ')}`); break }
        if (db.prepare('SELECT 1 FROM decisions WHERE mission = ? AND task = ?').get(view.mission, t.id)) { no('arbitrate: already decided'); break }
        commands.push(decisionCommand(boss, t, tradeoff, d.selected, { evidence: [`orchestrator:${caller.id}`, `reason:${said(d.text, 300) || 'none given'}`], debated: true }))
        break
      }
      case 'message': {
        if (!(d.to === 'user' || member(d.to)) || !said(d.text)) { no('message: a recipient and a text are needed'); break }
        o('message.send', { to: d.to, intent: d.to === 'user' ? 'WARN' : 'INFORM', thread: `note-${caller.id}-${commands.length}`, content: said(d.text, 600) })
        break
      }
      case 'finish': {
        // What no required criterion needs is retired; the mission closes by its own criteria.
        const needed = new Set(view.criteria.filter(c => c.required).map(c => c.id))
        for (const x of view.tasks) if (!over(x) && ['ready', 'blocked'].includes(x.state) && !x.criteria.some(c => needed.has(c))) o('task.cancel', { task: x.id, reason: said(d.text) || 'objective met' })
        break
      }
      default: no(`unknown op: ${d.op}`)
    }
  }
  return { commands, refused }
}

/** A peer decides for itself: what it does next, a task it found, a question, a word, its own rest. */
export function hiveDirectives(view, caller, list, db) {
  const commands = []
  const refused = []
  const me = caller.agent
  const o = (type, payload) => commands.push({ type, author: me, payload })
  const rows = () => view.agents.filter(a => a.id !== me && a.state !== 'dormant' && a.state !== 'archived')
  for (const d of list.slice(0, 3)) {
    const no = why => refused.push({ directive: d, why })
    switch (d.op) {
      case 'choose': {
        const [action, name] = String(d.selected ?? '').split(':')
        const t = name ? view.task(name) : null
        if (!['produce', 'repair', 'explore', 'verify', 'reply', 'consolidate'].includes(action) || (action !== 'consolidate' && !t)) { no(`choose: not an action of the candidates: ${d.selected}`); break }
        o('intent.choose', { key: d.selected })
        break
      }
      case 'rest': o('intent.choose', { key: 'rest' }); break
      case 'propose': {
        if (!word(d.task) || !said(d.text)) { no('propose: a new short id and a title are needed'); break }
        if (view.task(d.task)) { no(`propose: ${d.task} exists`); break }
        const files = (d.files ?? []).filter(f => typeof f === 'string' && f && !f.startsWith('/') && !f.includes('..')).slice(0, 8)
        o('task.propose', { task: d.task, title: said(d.text, 300), writeSet: files, domain: word(d.domain) ? d.domain : 'general', deps: [], criteria: [] })
        break
      }
      case 'ask': case 'tell': {
        const t = d.task ? view.task(d.task) : null
        const to = word(d.to) && rows().some(a => a.id === d.to) ? d.to : word(d.domain) && rows().length ? { domain: d.domain } : null
        if (!to || !said(d.text)) { no(`${d.op}: someone to talk to and a text are needed`); break }
        o('message.send', { to, intent: d.op === 'ask' ? 'REQUEST' : 'INFORM', thread: `${d.op}-${me}-${caller.id}`, task: t && !over(t) ? t.id : undefined, replyExpected: d.op === 'ask', content: said(d.text, 600) })
        break
      }
      case 'sleep': o('agent.sleep', { agent: me }); break
      default: no(`unknown op: ${d.op}`)
    }
  }
  return { commands, refused }
}
