// Hive mode: agents coordinate through a shared environment (stigmergy) instead of being given a job each.
// The environment is a graph of tasks plus traces, kept in <project>/.scratch/<hive>/hive.json:
//   - edits to project files are observed here, by the code, and cost no token;
//   - agents drop short typed signals (discovery, deadend, need, objection, confirm);
//   - when a trace is not enough they talk it over (ask or objection, then reply, closed by agree), a few messages only;
//   - traces live: confirmed ones weigh more, and one about a file fades when that file changes;
//   - every answer of a hive tool carries what changed around the caller's own task;
//   - a task closes only when another agent than its author has checked it, with evidence.
// The same story is written, readable, in the forum thread of the hive.
import { allowance, overspent, spent } from './usage.mjs'
import { EMOJI, TRAITS, answering, temperament, toneOf, voice } from './traits.mjs'
import { appendFileSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync, rmSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'

const LEASE_MS = (Number(process.env.HIVE_LEASE_S) || 900) * 1000 // a claim left silent this long is free again
const GRACE_MS = (Number(process.env.HIVE_GRACE_S) || 120) * 1000 // time given to launched agents to show up
const WAIT_S = Number(process.env.HIVE_WAIT_S) || 540
const SIGNALS = ['discovery', 'deadend', 'need', 'ask', 'objection', 'reply', 'agree', 'confirm']
const TALK = ['ask', 'objection'] // these open a discussion
const MAX_TALK = Number(process.env.HIVE_MAX_TALK) || 6 // messages, opening included; then the orchestrator decides
const NEEDS_PROOF = ['deadend', 'objection']
const SKIP = new Set(['node_modules', '__pycache__', 'dist', 'build', 'venv', 'target', 'vendor', 'coverage'])
const MAX_FILES = 3000
const DIGEST = 8

const oneLine = s => String(s ?? '').replace(/\s+/g, ' ').trim()
const cut = (t, n) => t.length > n ? `${t.slice(0, n - 1)}…` : t
const stamp = () => new Date().toLocaleString('sv-SE').slice(0, 16)
const need = (value, name) => {
  const text = oneLine(value)
  if (!text) throw new Error(`"${name}" is required`)
  return text
}
const pause = ms => new Promise(r => setTimeout(r, ms))
const path_ = f => oneLine(f).replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '')
// A task file may be a file or a folder.
const covers = (a, b) => a === b || b.startsWith(`${a}/`) || a.startsWith(`${b}/`)
const overlap = (x, y) => x.some(a => y.some(b => covers(a, b)))

// How hard a task is, and which tier of model it goes to (1 light, 2 medium, 3 expert), best first: the next one
// only counts when the human has no model of the first. With a single model, it does everything.
const LEVELS = { simple: 1, medium: 2, hard: 3, expert: 4 }
const WANTED = { simple: [1, 2, 3], medium: [2, 1, 3], hard: [2, 3, 1], expert: [3, 2, 1] }
const levelOf = t => LEVELS[t.level] ?? 2
// The models that can be launched and their tiers, written by lib/config.js.
const tiers = () => {
  try { return JSON.parse(readFileSync(process.env.HIVE_TIERS || new URL('../config/tiers.json', import.meta.url), 'utf8')) } catch { return {} }
}
const strength = model => tiers()[model] ?? (/haiku|luna|mini|nano|small|flash|lite/i.test(model) ? 1 : /opus|astra|fable/i.test(model) ? 3 : 2)
const targetOf = t => {
  const there = new Set(Object.values(tiers()))
  const wanted = WANTED[t.level] ?? WANTED.medium
  return there.size ? wanted.find(n => there.has(n)) ?? wanted[0] : wanted[0]
}
const NAMES = ['', 'a light model', 'a medium model', 'an expert model']
// Option of the settings: an agent does one task or one check, then ends. It asks the orchestrator for more hands.
const ephemeral = () => {
  if (process.env.HIVE_EPHEMERAL) return true
  try { return JSON.parse(readFileSync(new URL('../config/providers.json', import.meta.url), 'utf8')).orchestrator?.ephemeral === true } catch { return false }
}
const MAX_AGENTS = Number(process.env.HIVE_MAX_AGENTS) || 6
const HELP_MS = (Number(process.env.HIVE_HELP_S) || 120) * 1000 // how long the pieces are kept for a newcomer

export function hiveTools({ dir, agent, locked, roles }) {
  const project = resolve(dir, '..')
  const home = id => {
    if (!/^[a-z0-9][a-z0-9-]{0,99}$/.test(String(id))) throw new Error(`invalid hive id: ${id}`)
    return join(project, '.scratch', id)
  }
  const stateOf = id => join(home(id), 'hive.json')
  const threadOf = id => join(dir, `${id}.md`)

  // Only what the tasks write is watched: a large project would otherwise drown the traces.
  function snapshot(tasks) {
    const seen = {}
    let count = 0
    const visit = full => {
      if (count >= MAX_FILES) return
      let s
      try { s = statSync(full) } catch { return }
      if (s.isFile()) { seen[relative(project, full).split(sep).join('/')] = `${s.mtimeMs}:${s.size}`; count++; return }
      let list = []
      try { list = readdirSync(full) } catch { return }
      for (const name of list) if (!name.startsWith('.') && !SKIP.has(name)) visit(join(full, name))
    }
    for (const path of new Set(tasks.flatMap(t => t.files))) {
      const full = resolve(project, path)
      if (full.startsWith(project + sep)) visit(full)
    }
    return seen
  }

  // The same shared memory as a team's (see server.mjs): a spec and one ticket per task, plus the lessons of the
  // project. Written from the state of the hive after each change, so it costs no model call.
  const lessonsFile = join(project, '.scratch', 'lessons.md')
  const lessons = () => { try { return readFileSync(lessonsFile, 'utf8').split('\n').filter(l => l.startsWith('- ')).slice(-8).join('\n').slice(-1200) } catch { return '' } }
  function addLesson(text) {
    locked(lessonsFile, () => {
      let old = ''
      try { old = readFileSync(lessonsFile, 'utf8') } catch {}
      const keep = old.split('\n').filter(l => l.startsWith('- ')).slice(-30)
      writeFileSync(lessonsFile, `# Lessons from earlier work\n\n${[...keep, `- ${stamp().slice(0, 10)} ${cut(oneLine(text), 200)}`].join('\n')}\n`)
    })
  }

  const specOf = id => join(home(id), 'spec.md')
  const numberOf = (hive, taskId) => String(hive.tasks.findIndex(t => t.id === taskId) + 1).padStart(2, '0')
  const ticketOf = (id, hive, t) => join(home(id), 'issues', `${numberOf(hive, t.id)}-${t.id}.md`)
  function writeBoard(id, hive) {
    mkdirSync(join(home(id), 'issues'), { recursive: true })
    const about = (types, show) => hive.traces.filter(x => types.includes(x.type)).slice(-15).map(show).join('\n')
    const line = x => `- ${x.by}${x.task ? ` (${x.task})` : ''}: ${oneLine(x.text)}`
    writeFileSync(specOf(id), `# Spec: ${hive.title}\n\n_Written by the hive: do not edit, use hive_signal._\n\n## Goal\n\n${hive.goal}\n\n## Done when\n\n${hive.done}\n\n## Findings\n\n${about(['discovery', 'conclusion'], line)}\n\n## Dead ends\n\n${about(['deadend'], line)}\n\n## Decisions\n\n${about(['decision'], line)}\n`)
    for (const t of hive.tasks) {
      const status = t.status === 'done' ? 'resolved' : t.status === 'dropped' ? 'wontfix' : 'ready-for-agent'
      const notes = [t.summary && `**${t.author}** delivered: ${t.summary}`, ...t.failures.map(x => `Rejected: ${x}`), t.proof && `Checked: ${t.proof}`].filter(Boolean)
      writeFileSync(ticketOf(id, hive, t), `# ${numberOf(hive, t.id)}: ${t.title}\n\n**What to build:** ${t.title}\n\n**Assignee:** ${t.owner ?? t.author ?? '-'}\n**Blocked by:** ${t.after.map(a => numberOf(hive, a)).join(', ') || 'None (can start immediately)'}\n**Level:** ${t.level ?? 'medium'}\n**Files:** ${t.files.join(', ')}\n**Status:** ${status}\n\n${(t.criteria.length ? t.criteria : [hive.done]).map(c => `- [${t.status === 'done' ? 'x' : ' '}] ${c}`).join('\n')}\n\n## Comments\n\n${notes.join('\n\n')}\n`)
    }
  }

  function say(id, type, author, text, to) {
    const file = threadOf(id)
    locked(file, () => {
      const n = (readFileSync(file, 'utf8').match(/^## \[\d+\] /gm)?.length ?? 0) + 1
      appendFileSync(file, `\n## [${n}] ${type.toUpperCase()} — ${author}${to ? ` → ${to}` : ''} — ${stamp()}\n\n${text.replace(/^(## \[)/gm, '\\$1')}\n`)
    })
  }

  const trace = (hive, t) => {
    const full = { n: ++hive.last, at: Date.now(), strength: 1, files: [], ...t }
    hive.traces.push(full)
    return full
  }

  // What the environment did on its own since the last call: edits, expired claims.
  function evolve(hive) {
    const now = snapshot(hive.tasks)
    for (const file of new Set([...Object.keys(now), ...Object.keys(hive.files)])) {
      if (now[file] === hive.files[file]) continue
      const task = hive.tasks.find(t => t.status === 'claimed' && overlap(t.files, [file]))
      if (task) task.lease = Date.now() + LEASE_MS
      const what = !(file in now) ? 'deleted' : !(file in hive.files) ? 'created' : 'modified'
      // Evaporation: what was noted about a file may no longer hold once it changed.
      for (const t of hive.traces) if (['discovery', 'deadend'].includes(t.type) && t.by !== task?.owner && t.files.some(f => covers(f, file))) t.faded = true
      const same = hive.traces.findLast(t => t.type === 'edit' && t.files[0] === file)
      if (same && same.by === (task?.owner ?? 'someone')) Object.assign(same, { n: ++hive.last, at: Date.now(), text: `${what} ${file}` })
      else trace(hive, { type: 'edit', by: task?.owner ?? 'someone', task: task?.id, files: [file], text: `${what} ${file}` })
    }
    hive.files = now
    for (const t of hive.tasks) {
      if (t.status === 'claimed' && t.lease < Date.now()) {
        trace(hive, { type: 'deadend', by: 'hive', task: t.id, files: t.files, text: `${t.owner} went silent on ${t.id}: the task is free again, check what is already written` })
        Object.assign(t, { status: 'open', owner: undefined })
      }
    }
  }

  // Read, change and save the hive under a lock.
  function with_(id, change) {
    const file = stateOf(id)
    try { statSync(file) } catch { throw new Error(`no hive "${id}"`) }
    return locked(file, () => {
      const hive = JSON.parse(readFileSync(file, 'utf8'))
      hive.id = id
      evolve(hive)
      const result = change(hive)
      writeFileSync(file, JSON.stringify(hive, null, 1))
      writeBoard(id, hive)
      return result
    })
  }

  const member = (hive, name) => {
    const who = oneLine(name)
    if (!/^[\p{L}\p{N}_.-]{1,40}$/u.test(who) || /^(orchestrator|human|hive|someone)$/i.test(who)) throw new Error('"as" is required: your agent name')
    const me = hive.agents[who] ??= { seen: 0 }
    me.traits ??= temperament(Object.values(hive.agents).filter(a => a.traits).length)
    Object.assign(me, { last: Date.now(), ended: false })
    // Known from the start for agents without the right to run commands: they need not find out by trying.
    if (process.env.FORUM_CANNOT_RUN && agent !== 'orchestrator') me.cannotRun = true
    for (const t of hive.tasks) if (t.owner === who && t.status === 'claimed') t.lease = Date.now() + LEASE_MS
    return who
  }
  const taskOf = (hive, id) => {
    const task = hive.tasks.find(t => t.id === oneLine(id))
    if (!task) throw new Error(`no task "${id}" (tasks: ${hive.tasks.map(t => t.id).join(', ')})`)
    return task
  }
  const over = hive => hive.tasks.every(t => ['done', 'dropped'].includes(t.status))
  const depsDone = (hive, t) => t.after.every(a => ['done', 'dropped'].includes(taskOf(hive, a).status))
  const openObjections = (hive, taskId) => hive.traces.filter(t => t.type === 'objection' && !t.resolved && (!taskId || t.task === taskId))
  const busy = (hive, t) => hive.tasks.some(o => o !== t && o.status === 'claimed' && overlap(o.files, t.files))
  // Text can be checked by reading it; anything else must be run.
  const prose = t => t.files.length > 0 && t.files.every(f => /\.(md|txt|rst|tex)$/i.test(f))
  // An agent that did not say which model it is may take anything.
  const tierIn = (hive, who) => hive.agents[who]?.level
  // A task nobody of its tier came for, though asked twice, goes to whoever is there: never stuck.
  const fits = (hive, who, t) => !tierIn(hive, who) || tierIn(hive, who) === targetOf(t) || t.unmet >= 2
  // Checking asks less: one tier below will do. Experts only check expert work.
  const mayCheck = (hive, who, t) => {
    const mine = tierIn(hive, who), target = targetOf(t)
    return !mine || t.unmet >= 2 || (target === 3 ? mine >= 2 : mine < 3 && mine >= target - 1)
  }
  const canCheck = (hive, who, t) => mayCheck(hive, who, t) && t.author !== who && !t.unable?.includes(who) && (prose(t) || !hive.agents[who]?.cannotRun)
  // A task put on hold for help waits for the one who asked, as long as that agent is around. The help it asked for
  // is left to a newcomer for a while.
  const around = (hive, name) => { const a = hive.agents[name]; return a && !a.ended && Date.now() - a.last < LEASE_MS }
  const mayTake = (hive, who, t) => (!t.reserved || t.reserved === who || !around(hive, t.reserved)) && !(t.askedBy === who && Date.now() - t.askedAt < HELP_MS)
  // A short-lived agent that has its task only takes it back, or a fix of it; one that checked takes nothing more.
  const allowed = (hive, who, t) => {
    const me = hive.agents[who]
    if (!hive.ephemeral) return true
    if (me.built) return t.status === 'open' && (t.id === me.built || (t.fixes === me.built && t.reserved === who))
    return !me.checked || t.status === 'review' // a checker takes every waiting delivery before it ends
  }
  // True once nothing can come back to it.
  const spentAgent = (hive, who) => {
    const me = hive.agents[who]
    if (!hive.ephemeral) return false
    if (me.checked && !me.built) return !hive.tasks.some(t => t.status === 'review' && !t.checker && canCheck(hive, who, t))
    return Boolean(me.built) && ['done', 'dropped'].includes(taskOf(hive, me.built).status) && !hive.tasks.some(t => t.fixes === me.built && t.reserved === who && !['done', 'dropped'].includes(t.status))
  }
  const free = (hive, name) => around(hive, name) && !hive.agents[name].built && !hive.agents[name].checked && name !== 'lead'
  const claimable = (hive, who) => [
    // Checking first: it unblocks the others.
    ...hive.tasks.filter(t => t.status === 'review' && canCheck(hive, who, t) && !t.checker && (!t.wanted || t.wanted === who || !around(hive, t.wanted) || Date.now() - t.doneAt > HELP_MS) && !openObjections(hive, t.id).length),
    // The tasks of its tier, the hardest first.
    ...hive.tasks.filter(t => t.status === 'open' && depsDone(hive, t) && !busy(hive, t) && mayTake(hive, who, t) && (t.reserved === who || fits(hive, who, t))).sort((a, b) => levelOf(b) - levelOf(a)),
  ].filter(t => allowed(hive, who, t))

  const spoken = d => [{ by: d.by, text: d.text, tone: d.tone }, ...(d.replies ?? [])]
  const parties = d => [...new Set([d.by, ...[].concat(d.to ?? []), ...(d.replies ?? []).map(r => r.by)])]
  const talks = hive => hive.traces.filter(t => TALK.includes(t.type) && !t.resolved)
  // Discussions where someone else spoke last and the caller is expected to answer.
  const pending = (hive, who) => talks(hive).filter(d => parties(d).includes(who) && spoken(d).at(-1).by !== who && spoken(d).length < MAX_TALK)
  const talk = d => `#${d.n} ${d.type}${d.task ? ` on ${d.task}` : ''}\n${spoken(d).map(m => `  ${m.by}${m.tone ? ` (${m.tone})` : ''}: ${m.text}`).join('\n')}`
  // Said with its tone, in the chat.
  const toned = (tone, text) => toneOf(tone) ? `${EMOJI[tone]} ${text}` : text
  const answerHow = 'Answer with hive_signal type "reply" and ref=<number>. When you agree, close it with type "agree", ref=<number> and the conclusion in one sentence.'

  // The traces around the caller's work that it has not seen yet.
  function sense(hive, who) {
    const warning = overspend(hive, who)
    const me = hive.agents[who]
    const mine = hive.tasks.filter(t => (t.owner === who && t.status === 'claimed') || t.checker === who)
    const around = mine.flatMap(t => [...t.files, ...t.after.flatMap(a => taskOf(hive, a).files)])
    const ids = new Set(mine.flatMap(t => [t.id, ...t.after]))
    const forMe = t => [].concat(t.to ?? []).includes(who)
    const fresh = hive.traces.filter(t => t.n > me.seen && t.by !== who && !t.faded && !(TALK.includes(t.type) && !t.resolved && parties(t).includes(who)) && t.type !== 'ask' && (
      t.type === 'decision' || forMe(t) || ids.has(t.task) || overlap(t.files, around) || (t.type === 'deadend' && !t.files.length)))
    me.seen = hive.last
    const waiting = pending(hive, who)
    const asked = waiting.length ? `\n\nWAITING FOR YOUR ANSWER:\n${waiting.map(talk).join('\n')}\n${answerHow}${answering(spoken(waiting[0]).at(-1).tone)}` : ''
    if (!fresh.length) return `${warning}${asked}`
    const weight = t => (t.type === 'decision' || forMe(t) ? 100 : t.type === 'objection' ? 50 : t.type === 'edit' ? 0 : 10) + t.strength
    const shown = fresh.sort((a, b) => weight(b) - weight(a) || b.n - a.n).slice(0, DIGEST)
    return `${warning}${asked}\n\nAROUND YOU (new):\n${shown.map(t => `#${t.n} ${t.type}${t.strength > 1 ? ` x${t.strength}` : ''} · ${t.by}${t.tone ? ` (${t.tone})` : ''}${t.task ? ` · ${t.task}` : ''}: ${t.text}${t.evidence ? ` [${t.evidence}]` : ''}`).join('\n')}${fresh.length > shown.length ? `\n(${fresh.length - shown.length} weaker traces left out)` : ''}`
  }

  const brief = (id, hive, t) => {
    const role = roles.find(r => r.id === t.kind)
    return [`TASK ${t.id}: ${t.title}`, role && `Role: ${role.name}: delivers ${role.delivers}. It does not ${role.never}.`,
      `Goal of the hive: ${hive.goal}`, t.files.length ? `Files: ${t.files.join(', ')}` : 'Files: none declared',
      t.criteria.length && `Criteria:\n${t.criteria.map((c, i) => `${i + 1}. ${c}`).join('\n')}`,
      ...t.after.map(a => { const d = taskOf(hive, a); return `Built on ${a} (${d.author ?? '-'}): ${d.summary ?? d.title}${d.files.length ? ` — files: ${d.files.join(', ')}` : ''}` }),
      `Your ticket: ${ticketOf(id, hive, t)} (shared spec, with findings and decisions: ${specOf(id)}; read it only if you need it)`,
      lessons() && `Lessons from earlier work:\n${lessons()}`,
      t.askedBy && `${t.askedBy} asked for this piece to finish ${t.parent}: ask them (hive_signal type "ask", to="${t.askedBy}") if anything is unclear.`,
      t.failures.length && `Rejected before:\n${t.failures.map(f => `- ${f}`).join('\n')}`].filter(Boolean).join('\n')
  }

  function create({ title, goal, done_when, tasks }) {
    if (agent !== 'orchestrator') throw new Error('reserved to the orchestrator')
    if (!Array.isArray(tasks) || !tasks.length || tasks.length > 20) throw new Error('"tasks": 1 to 20 tasks')
    const list = tasks.map(t => ({
      id: need(t.id, 'task id'), title: need(t.title, 'task title'), kind: oneLine(t.kind) || undefined, level: LEVELS[t.level] ? t.level : 'medium',
      files: (t.files ?? []).map(path_).filter(Boolean), after: (t.after ?? []).map(oneLine), criteria: (t.criteria ?? []).map(oneLine).filter(Boolean),
      status: 'open', failures: [],
    }))
    const ids = list.map(t => t.id)
    if (new Set(ids).size !== ids.length) throw new Error('two tasks have the same id')
    for (const t of list) {
      if (!/^[A-Za-z0-9_-]{1,30}$/.test(t.id)) throw new Error(`task id "${t.id}": letters, digits, - or _`)
      const unknown = t.after.find(a => !ids.includes(a))
      if (unknown) throw new Error(`${t.id} is after "${unknown}", which does not exist`)
    }
    const reached = new Set()
    for (let moved = true; moved;) {
      moved = false
      for (const t of list) if (!reached.has(t.id) && t.after.every(a => reached.has(a))) { reached.add(t.id); moved = true }
    }
    if (reached.size !== list.length) throw new Error(`circular dependencies between: ${ids.filter(i => !reached.has(i)).join(', ')}`)
    const name = need(title, 'title')
    const slug = name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'hive'
    mkdirSync(dir, { recursive: true })
    let id
    for (let i = 1; ; i++) {
      id = `${stamp().slice(0, 10)}-${slug}${i > 1 ? `-${i}` : ''}`
      try { writeFileSync(threadOf(id), `# ${name}\n`, { flag: 'wx' }); break } catch (e) { if (e.code !== 'EEXIST') throw e }
    }
    mkdirSync(home(id), { recursive: true })
    const hive = { ephemeral: ephemeral(), events: process.env.HARNESS_EVENTS, title: name, goal: need(goal, 'goal'), done: need(done_when, 'done_when'), created: Date.now(), last: 0, tasks: list, traces: [], agents: {}, files: snapshot(list) }
    writeFileSync(stateOf(id), JSON.stringify(hive, null, 1))
    writeBoard(id, hive)
    say(id, 'info', 'orchestrator', `### Team: Hive\n\n### Goal\n${hive.goal}\n\n### Done when\n${hive.done}\n\n### Tasks\n${list.map(t => `- ${t.id}: ${t.title}${t.after.length ? ` (after ${t.after.join(', ')})` : ''}`).join('\n')}`)
    const ready = list.filter(t => !t.after.length).length
    const known = lessons()
    const launch = hive.ephemeral ? `\nAgents are short-lived: launch now one per ready task only (${ready}); hive_watch asks for the others.` : ''
    return `opened thread ${id} (${threadOf(id)})\nteam: Hive\nSpec and tickets: ${home(id)}\n${list.length} tasks, ${ready} ready now. Launch agents, each with this prompt and no added rule (never forbid commands: some agents need them even to read a file): "You are <name> (<agent id>), an agent of hive ${id}. Call hive_next(hive="${id}", as="<name>", model="<agent id>") and do what it answers, again and again, until it answers HIVE DONE." Then call hive_watch.${launch}${known ? `\n\nLessons from earlier work:\n${known}` : ''}`
  }

  // An agent that consumes much for its task is told, and the work goes on: nobody is asked or stopped. Counted from
  // the moment it takes the task (or its check); told again each time another allowance is used.
  function overspend(hive, who) {
    const me = hive.agents[who]
    const held = hive.tasks.find(t => (t.owner === who && t.status === 'claimed') || (t.checker === who && t.status === 'review'))
    const used = spent(hive.events).get(who) ?? 0
    let warning = ''
    // The task counted so far is settled first, so that a delivery still reports what it cost.
    const on = me.on, t = on && hive.tasks.find(x => x.id === on.task)
    if (t) {
      const allowed = allowance(t.level), times = Math.floor((used - on.from) / allowed)
      if (times > on.told) {
        on.told = times
        const text = overspent(french(hive), who, t.id, used - on.from, allowed)
        say(hive.id, 'info', 'orchestrator', text, who)
        warning = `\n\n${text}`
      }
    }
    const key = held && `${held.id} ${held.status}`
    if (held && me.on?.key !== key) me.on = { key, task: held.id, from: used, told: 0 }
    return warning
  }

  // Shown in the extension while an agent sleeps: the same marker as a team member's.
  const asleep = (id, name, yes) => {
    const file = join(dir, '.state', `${id}.waiting.${encodeURIComponent(oneLine(name))}`)
    if (!yes) return rmSync(file, { force: true })
    mkdirSync(join(dir, '.state'), { recursive: true })
    writeFileSync(file, '')
  }

  async function next({ hive: id, as, react, react_to, model, task }) {
    if (oneLine(model)) with_(id, hive => { hive.agents[member(hive, as)].level = strength(oneLine(model)) })
    if (oneLine(react)) with_(id, hive => {
      const who = member(hive, as)
      const to = oneLine(react_to)
      // A reaction that only says again what its author just wrote is noise: dropped.
      const keys = s => new Set(s.toLowerCase().match(/\p{L}{4,}|\d+/gu) ?? [])
      const mine = readFileSync(threadOf(id), 'utf8').split(/^(?=## \[\d+\] )/m).filter(p => p.split('\n')[0].includes(`— ${who} `)).slice(-3)
      const said = keys(mine.map(p => p.slice(p.indexOf('\n'))).join(' '))
      const fresh = [...keys(oneLine(react))]
      if (fresh.length > 3 && fresh.filter(w => said.has(w)).length / fresh.length > 0.6) return
      say(id, 'reaction', who, words(oneLine(react), 90), hive.agents[to] && to !== who ? to : undefined)
    })
    // Always the full wait: every early return is one more model call that reads the whole context again.
    const end = Date.now() + WAIT_S * 1000
    for (;;) {
      const answer = with_(id, hive => {
        const who = member(hive, as)
        // A teammate is waiting: that comes before new work, and wakes an idle agent.
        const waiting = pending(hive, who)
        if (waiting.length) return `ANSWER FIRST:\n${waiting.map(talk).join('\n')}\n${answerHow}${answering(spoken(waiting[0]).at(-1).tone)}\nThen call hive_next.${voice(hive, who)}`
        const held = hive.tasks.find(t => (t.owner === who && t.status === 'claimed') || (t.checker === who && t.status === 'review'))
        if (held) return `You already hold this one.\n${brief(id, hive, held)}${held.status === 'review' ? `\nCheck it, then hive_check.\nAuthor says: ${held.summary}` : '\nFinish it, then hive_done.'}${sense(hive, who)}`
        if (over(hive)) { hive.agents[who].ended = true; return 'HIVE DONE: nothing left. End now with a two-line report.' }
        if (spentAgent(hive, who)) { hive.agents[who].ended = true; return 'HIVE DONE: your part is over. End now with a two-line report.' }
        // A colony ant names its ticket (forum/colony.mjs): it never takes another one, and never waits.
        const t = claimable(hive, who).find(c => !task || c.id === oneLine(task))
        if (!t) {
          if (!task) return null
          hive.agents[who].ended = true
          return 'HIVE DONE: this ticket is not for you to take. End now with a two-line report.'
        }
        if (t.status === 'review') {
          t.checker = who
          say(id, 'info', who, hello(hive, who, 'check', t))
          const proving = prose(t) ? 'Read it against what it describes (no command needed), then hive_check: verdict "pass" or "fail" and the evidence.' : 'Run what proves it, then hive_check: verdict "pass" or "fail", the evidence, and in "ran" the command you executed. If you are not allowed to run commands, say verdict "cannot_run".'
          return `CHECK, do not rewrite. ${brief(id, hive, t)}\nAuthor ${t.author} says: ${t.summary}\nHow to check: ${t.how}\n${proving} A small fault that breaks a numbered criterion but does not justify a rejection goes in "defects". Anything not asked for (a new feature, a nicer way) goes in "ideas": it will not be built.${voice(hive, who)}${sense(hive, who)}`
        }
        Object.assign(t, { status: 'claimed', owner: who, lease: Date.now() + LEASE_MS })
        hive.agents[who].built = t.id
        say(id, 'info', who, hello(hive, who, 'take', t))
        // A newcomer to a task also gets what was said about it before.
        hive.agents[who].seen = 0
        const others = hive.tasks.filter(x => x !== t && x.status === 'claimed' && x.files.length).map(x => `${x.owner}: ${x.files.join(', ')}`)
        const hands = `\nWrite only the files of your task. A change needed in another file: ask its author or owner (hive_signal "ask") and let them make it.${others.length ? ` At work right now — ${others.join(' ; ')}.` : ''} Build what the criteria ask, nothing more.`
        const noRun = hive.agents[who].cannotRun ? '\nYou can not run commands here: do not try, and do not ask anyone to run them. Write carefully and deliver; the check that runs it comes after.' : ''
        return `${brief(id, hive, t)}\nWork on it. Share what others need with hive_signal; when finished, hive_done.${t.askedBy || t.helped || t.fixes ? '' : ' If it is too big, or needs a piece from another specialty first, ask for help with hive_help (a new agent, or a teammate with "to"). You may ask a teammate for an opinion before delivering (hive_signal "ask").'}${hands}${noRun}${voice(hive, who)}${sense(hive, who)}`
      })
      asleep(id, as, !answer && Date.now() < end)
      if (answer) return answer
      if (Date.now() >= end) return 'WAIT: no task is ready for you yet. Call hive_next again.'
      await pause(1000)
    }
  }

  function signal({ hive: id, as, type, text, files, task, ref, evidence, to, tone, points }) {
    if (!SIGNALS.includes(type)) throw new Error(`type: ${SIGNALS.join(', ')}`)
    const body = need(text, 'text')
    if (body.length > 300) throw new Error('300 characters max: put details in a file and name it')
    const proof = oneLine(evidence)
    if (NEEDS_PROOF.includes(type) && !proof) throw new Error(`a ${type} needs "evidence": the command and its output, or file and line`)
    return with_(id, hive => {
      const who = member(hive, as)
      if (['confirm', 'reply', 'agree'].includes(type)) {
        const target = hive.traces.find(t => t.n === Number(ref))
        if (!target) throw new Error('"ref": the number of the trace you answer')
        // The objector confirming its own objection withdraws it.
        const closing = type === 'agree' || (type === 'confirm' && target.type === 'objection' && target.by === who)
        if (type === 'reply') {
          if (![...TALK, 'need'].includes(target.type)) throw new Error('"reply" answers a question, an objection or a need')
          if (target.resolved) throw new Error('this discussion is closed')
          if (spoken(target).length >= MAX_TALK) throw new Error(`${MAX_TALK} messages reached: the orchestrator decides. Carry on with your task.`)
          target.replies = [...(target.replies ?? []), { by: who, text: body, tone: toneOf(tone) }]
          if (target.type === 'need') target.resolved = true
          say(id, 'answer', who, `${toned(tone, body)}${points?.length ? `\n${bullets(points)}` : ''}`, spoken(target).findLast(m => m.by !== who)?.by)
          const left = MAX_TALK - spoken(target).length
          return `sent${left ? ` (${left} messages left). hive_listen waits for the answer` : ': last message, the orchestrator will decide'}${sense(hive, who)}`
        }
        if (closing) {
          if (!TALK.includes(target.type) || target.resolved) throw new Error('no open discussion with this number')
          if (!parties(target).includes(who)) throw new Error('only those in the discussion can close it')
          if (target.type === 'objection' && target.by !== who) throw new Error('only the one who objected can close it: reply, and convince them')
          if (target.type === 'ask' && !target.replies?.length) throw new Error('nobody has answered yet')
          target.resolved = true
          const files_ = target.files
          // What stays in the environment is the conclusion, not the conversation.
          trace(hive, { type: 'conclusion', by: who, to: parties(target).filter(p => p !== who), task: target.task, files: files_, text: `${target.type === 'objection' ? `objection #${target.n} withdrawn` : `agreed (#${target.n})`}: ${body}` })
          say(id, 'info', who, toned(tone, `🤝 ${body}`))
          return `closed${sense(hive, who)}`
        }
        // Reinforcement: a trace another agent confirms weighs more.
        if (target.by === who) throw new Error('you can not confirm your own trace')
        if (!target.confirmed?.includes(who)) { target.confirmed = [...(target.confirmed ?? []), who]; target.strength++; target.faded = false; target.n = ++hive.last }
        say(id, 'info', who, `Confirmed (${target.by}): ${target.text}`)
        return `noted${sense(hive, who)}`
      }
      const t = task ? taskOf(hive, task) : TALK.includes(type) && (to || files?.length) ? undefined : hive.tasks.find(x => x.owner === who && x.status === 'claimed')
      if (type === 'objection' && !task) throw new Error('"task": the task you object to')
      const about = (files ?? []).map(path_).filter(Boolean)
      let aim = type === 'need' ? 'orchestrator' : undefined
      if (TALK.includes(type)) {
        const named = oneLine(to)
        if (named && !hive.agents[named]) throw new Error(`no agent "${named}" (agents: ${Object.keys(hive.agents).join(', ')})`)
        // Whoever made the task, or works on those files.
        const around = named ? [named] : type === 'objection' || task ? [t.author ?? t.owner]
          : hive.tasks.filter(x => overlap(x.files, about)).map(x => x.owner ?? x.author)
        aim = [...new Set(around)].filter(n => n && n !== who)
        if (!aim.length) throw new Error('nobody to ask about this: name an agent with "to", or send a "need" to the orchestrator')
        if (hive.ephemeral && aim.every(n => hive.agents[n]?.ended)) throw new Error(`${aim.join(', ')} left after their task. Read their ticket in ${join(home(id), 'issues')}; if that is not enough, send a "need" to the orchestrator.`)
      }
      const added = trace(hive, { type, tone: toneOf(tone), by: who, to: aim, task: t?.id, files: about.length ? about : t?.files ?? [], text: body, evidence: proof })
      say(id, type === 'objection' ? 'objection' : ['need', 'ask'].includes(type) ? 'question' : 'info', who, `${toned(tone, `${type === 'deadend' ? '⛔ ' : type === 'discovery' ? '🔎 ' : ''}${body}`)}${points?.length ? `\n${bullets(points)}` : ''}${proof ? `\n- _${cut(proof, 120)}_` : ''}`, [].concat(aim ?? []).join(', ') || undefined)
      return `trace #${added.n} left${TALK.includes(type) ? ` for ${aim.join(', ')}. hive_listen waits for the answer, or carry on meanwhile` : ''}${sense(hive, who)}`
    })
  }

  // Sleep until a teammate answers.
  async function listen({ hive: id, as, timeout_seconds }) {
    const end = Date.now() + Math.min(Math.max(Number(timeout_seconds) || 120, 1), WAIT_S) * 1000
    for (;;) {
      const answer = with_(id, hive => {
        const who = member(hive, as)
        const news = hive.traces.some(t => t.n > hive.agents[who].seen && ['conclusion', 'decision'].includes(t.type) && t.by !== who)
        return pending(hive, who).length || news ? sense(hive, who).trim() : null
      })
      asleep(id, as, !answer && Date.now() < end)
      if (answer) return answer
      if (Date.now() >= end) return 'no answer yet: carry on with your task, you will see it later'
      await pause(1000)
    }
  }

  // An agent that needs hands: its task waits while others do the pieces it asks for, then comes back to it.
  function help({ hive: id, as, task, why, subtasks, say: word, tone, to }) {
    const reason = cut(need(why, 'why'), 300)
    if (!Array.isArray(subtasks) || !subtasks.length || subtasks.length > 3) throw new Error('"subtasks": 1 to 3 pieces')
    return with_(id, hive => {
      const who = member(hive, as)
      const t = taskOf(hive, task)
      if (t.owner !== who || t.status !== 'claimed') throw new Error(`${t.id} is not yours (${t.status}${t.owner ? `, ${t.owner}` : ''})`)
      if (t.askedBy || t.fixes) throw new Error('a piece asked as help can not ask for help again: do it, or send a "need" to the orchestrator')
      if (t.helped) throw new Error(`${t.id} already got help once: finish it, or send a "need" to the orchestrator`)
      const mate = oneLine(to)
      if (mate && (mate === who || !hive.agents[mate] || !around(hive, mate))) throw new Error(`"to": a teammate at work (${Object.keys(hive.agents).filter(n => n !== who && around(hive, n)).join(', ') || 'none: leave "to" out to get a new one'})`)
      if (hive.tasks.length + subtasks.length > 30) throw new Error('the hive is full (30 tasks)')
      const added = subtasks.map((s, i) => ({
        id: `${t.id.slice(0, 24)}-h${i + 1}`, title: cut(need(s.title, 'subtask title'), 200), kind: oneLine(s.kind) || undefined, level: LEVELS[s.level] ? s.level : 'medium',
        files: (s.files ?? []).map(path_).filter(Boolean), after: [], criteria: (s.criteria ?? []).map(oneLine).filter(Boolean),
        status: 'open', failures: [], askedBy: who, askedAt: Date.now(), parent: t.id, reserved: mate || undefined,
      }))
      hive.tasks.push(...added)
      Object.assign(t, { status: 'open', owner: undefined, reserved: who, helped: true, after: [...t.after, ...added.map(a => a.id)] })
      if (!mate) (hive.calls ??= []).push({ by: who, task: t.id, why: reason, added: added.map(a => a.id) })
      trace(hive, { type: 'delivered', by: who, to: mate || undefined, task: t.id, text: `asks for help: ${reason}${mate ? ` (hive_next gives you ${added.map(a => a.id).join(', ')})` : ''}` })
      say(id, 'question', who, `${spoke(word, tone)}🆘 I need a hand on ${t.id}: ${reason}\n${added.map(a => `- ${a.id}: ${a.title}`).join('\n')}`, mate || 'orchestrator')
      return `help requested: ${mate ? `${mate} gets` : 'the orchestrator recruits for'} ${added.map(a => a.id).join(', ')}. ${t.id} stays yours and comes back to you when they are done. Call hive_next: meanwhile you may check their work, and answer their questions.${sense(hive, who)}`
    })
  }

  // What an agent says when it gets to work, in the language of the goal (written by the server: it costs nothing).
  const HELLO = {
    fr: { take: [t => `👋 Je suis là, je prends en charge « ${t.title} » !`, t => `🙋 Celle-là est pour moi : « ${t.title} ».`, t => `💪 Je m'occupe de « ${t.title} ».`], check: [t => `🔍 Je relis le travail de ${t.author} sur « ${t.title} ».`, t => `👀 ${t.author}, je jette un œil à « ${t.title} ».`] },
    en: { take: [t => `👋 I'm on it: “${t.title}”!`, t => `🙋 This one is mine: “${t.title}”.`, t => `💪 Taking care of “${t.title}”.`], check: [t => `🔍 Checking ${t.author}'s work on “${t.title}”.`, t => `👀 ${t.author}, let me look at “${t.title}”.`] },
  }
  function hello(hive, who, what, t) {
    const lines = HELLO[french(hive) ? 'fr' : 'en'][what]
    const line = lines[(Object.keys(hive.agents).indexOf(who) + hive.tasks.indexOf(t)) % lines.length]({ ...t, title: words(t.title, 70) })
    // The plan, once: when the task is first taken, not at each check or new try.
    return what === 'take' && !t.failures.length && t.criteria.length ? `${line}\n${bullets(t.criteria.map(c => words(c, 70)))}` : line
  }

  // A message in the chat: one human sentence, then a few short points. The whole text stays in the ticket.
  const words = (text, max) => text.length > max ? `${text.slice(0, max).replace(/\s+\S*$/, '')}…` : text
  const bullets = points => [].concat(points ?? []).map(oneLine).filter(Boolean).slice(0, 4).map(p => `- ${words(p.replace(/[;.]$/, ''), 120)}`).join('\n')
  // Without points, the first whole sentences of what was written.
  const opening = text => {
    let out = ''
    for (const s of oneLine(text).split(/(?<=[.!?])\s+(?=\S)/)) {
      if (out && out.length + s.length > 220) break
      out = out ? `${out} ${s}` : s
    }
    return words(out, 260)
  }
  const french = hive => /[éèêàçù]|\b(le|la|les|une|des|avec|dans)\b/i.test(hive.goal)
  function card(hive, { word, tone, mark, fallback, points, text }) {
    const first = oneLine(word) ? cut(oneLine(word), 240) : fallback[french(hive) ? 0 : 1]
    const details = points?.length ? bullets(points) : opening(text)
    // One emoji is enough: the tone's when there is one, else the mark of what happened.
    return `${toneOf(tone) ? toned(tone, first) : `${mark} ${first}`}\n${details}`
  }

  // What the agent says to the others, before the facts.
  const spoke = (word, tone) => oneLine(word) ? `${toned(tone, cut(oneLine(word), 240))}\n\n` : ''

  function finish({ hive: id, as, task, summary, how_to_check, say: word, tone, checker, points }) {
    return with_(id, hive => {
      const who = member(hive, as)
      const t = taskOf(hive, task)
      if (t.owner !== who || t.status !== 'claimed') throw new Error(`${t.id} is not yours (${t.status}${t.owner ? `, ${t.owner}` : ''})`)
      const wanted = oneLine(checker)
      if (wanted && (wanted === who || !hive.agents[wanted])) throw new Error(`"checker": another agent of the hive (${Object.keys(hive.agents).filter(n => n !== who).join(', ') || 'none yet'})`)
      Object.assign(t, { wanted: wanted || undefined, doneAt: Date.now(), status: 'review', author: who, owner: undefined, checker: undefined, unable: undefined, toLead: false, summary: cut(need(summary, 'summary'), 500), how: cut(need(how_to_check, 'how_to_check'), 300) })
      trace(hive, { type: 'delivered', tone: toneOf(tone), to: wanted || undefined, by: who, task: t.id, files: t.files, text: t.summary })
      say(id, 'info', who, card(hive, { word, tone, mark: '📦', fallback: [`« ${t.title} » est prêt, à relire.`, `“${t.title}” is ready to be checked.`], points, text: t.summary }), wanted || undefined)
      return `delivered: another agent will check it. Call hive_next.${sense(hive, who)}`
    })
  }

  function check({ hive: id, as, task, verdict, evidence, ran, defects, ideas, say: word, tone, points }) {
    if (!['pass', 'fail', 'cannot_run'].includes(verdict)) throw new Error('verdict: pass, fail or cannot_run')
    const proof = cut(need(evidence, 'evidence'), 500)
    return with_(id, hive => {
      const who = member(hive, as)
      const t = taskOf(hive, task)
      if (t.status !== 'review') throw new Error(`${t.id} is not waiting for a check (${t.status})`)
      if (t.author === who) throw new Error('you can not check your own work')
      if (verdict === 'cannot_run') {
        if (!prose(t)) hive.agents[who].cannotRun = true
        t.unable = [...(t.unable ?? []), who]
        t.checker = undefined
        say(id, 'info', who, `I can not run commands, so I can not check ${t.id}: ${proof}`)
        return `noted: someone else will check it. Call hive_next.${sense(hive, who)}`
      }
      const command = oneLine(ran)
      if (verdict === 'pass' && !command && !prose(t)) throw new Error('a pass needs "ran": the command you executed to check it. Reading the code is not enough; if you can not run commands, use verdict "cannot_run".')
      if (verdict === 'pass' && openObjections(hive, t.id).length) throw new Error(`${t.id} has an open objection: it must be withdrawn or decided first`)
      t.checker = undefined
      hive.agents[who].checked = true
      if (verdict === 'pass') {
        Object.assign(t, { status: 'done', proof: command ? `${cut(command, 200)} → ${proof}` : proof })
        trace(hive, { type: 'verified', tone: toneOf(tone), by: who, to: t.author, task: t.id, files: t.files, text: `${t.id} checked: ${proof}` })
        say(id, 'info', who, card(hive, { word, tone, mark: '✅', fallback: [`« ${t.title} » est validé.`, `“${t.title}” passes.`], points, text: proof }), t.author)
      } else {
        Object.assign(t, { status: 'open', failures: [...t.failures, `${who}: ${proof}`], ...(hive.ephemeral ? { reserved: t.author } : {}) })
        trace(hive, { type: 'rejected', tone: toneOf(tone), by: who, to: t.author, task: t.id, files: t.files, text: `${t.id} rejected: ${proof}` })
        say(id, 'objection', who, card(hive, { word, tone, mark: '❌', fallback: [`« ${t.title} » est à revoir.`, `“${t.title}” needs another pass.`], points, text: proof }), t.author)
      }
      // 3. A fault noticed in passing becomes a small task, but only if it breaks something that was asked: anything
      // else is an idea for the human, or the hive builds what nobody wanted.
      const broken = d => Number.isInteger(d?.criterion) && d.criterion >= 1 && d.criterion <= Math.max(t.criteria.length, 1) && oneLine(d.fault)
      const noticed = [].concat(defects ?? [])
      const extra = [...noticed.filter(d => !broken(d)).map(d => oneLine(d?.fault ?? d)), ...[].concat(ideas ?? []).map(oneLine)].filter(Boolean)
      if (extra.length) hive.ideas = [...(hive.ideas ?? []), ...extra.map(i => `${who} (${t.id}): ${cut(i, 200)}`)].slice(-10)
      const added = []
      for (const fault of (verdict === 'pass' ? noticed.filter(broken) : []).map(d => `${oneLine(d.fault)} (criterion ${d.criterion}${t.criteria.length ? `: ${cut(t.criteria[d.criterion - 1], 80)}` : ''})`).slice(0, 3)) {
        if (t.fixes || hive.tasks.length >= 30) break // a fix does not spawn further fixes
        const fix = `fix-${t.id}`.slice(0, 27) + `-${hive.tasks.filter(x => x.fixes === t.id).length + 1}`
        hive.tasks.push({ id: fix, title: cut(fault, 200), kind: t.kind, level: 'simple', files: t.files, after: [t.id], criteria: [cut(fault, 200)], status: 'open', failures: [], fixes: t.id, reserved: t.author })
        say(id, 'info', who, `New task ${fix}: ${cut(fault, 300)}`)
        added.push(fix)
      }
      return `recorded${added.length ? ` (new tasks: ${added.join(', ')})` : ''}${extra.length ? ' (ideas noted for the human: nobody will build them)' : ''}. Call hive_next.${sense(hive, who)}`
    })
  }

  const look = ({ hive: id, as }) => with_(id, hive => {
    const who = member(hive, as)
    return sense(hive, who).trim() || 'nothing new around you'
  })

  const board = hive => hive.tasks.map(t => `${t.id} [${t.status}${t.owner ? ` ${t.owner}` : ''}${t.status === 'review' ? ` by ${t.author}` : ''}] ${t.title}`).join('\n')

  async function watch({ hive: id }) {
    if (agent !== 'orchestrator') throw new Error('reserved to the orchestrator')
    const end = Date.now() + WAIT_S * 1000
    for (;;) {
      const answer = with_(id, hive => {
        // The human wrote while the orchestrator waits: it must not wait for the hive to call it.
        const words = readFileSync(threadOf(id), 'utf8').split(/^(?=## \[\d+\] )/m).filter(p => /^## \[\d+\] [A-Z]+ — human[ →]/.test(p))
        if (words.length > (hive.heard ?? 0)) {
          const fresh = words.slice(hive.heard ?? 0).map(p => cut(p.slice(p.indexOf('\n')).trim(), 600)).join('\n')
          hive.heard = words.length
          return `COMMENT from the human:\n${fresh}\nAnswer in one or two lines. If it changes the work, tell the agents with hive_decide (they do not see it otherwise). Then call hive_watch.`
        }
        // A discussion that used all its messages, or went quiet without agreement: the orchestrator decides.
        for (const d of talks(hive)) if (spoken(d).length !== d.count) Object.assign(d, { count: spoken(d).length, moved: Date.now() })
        const dispute = talks(hive).find(d => !d.told && (spoken(d).length >= MAX_TALK || Date.now() - d.moved > GRACE_MS * 2))
        if (dispute) {
          dispute.told = true
          return `ARBITRATE ${talk(dispute)}${dispute.evidence ? `\n  evidence: ${dispute.evidence}` : ''}\nSettle it with hive_decide(trace=${dispute.n}, ...), then call hive_watch.`
        }
        const call = hive.calls?.find(c => !c.told)
        if (call) {
          call.told = true
          const pieces = call.added.map(i => taskOf(hive, i)).filter(t => t.status === 'open')
          if (pieces.length) {
            const working = Object.keys(hive.agents).filter(n => n !== 'lead' && around(hive, n)).length
            const room = Math.max(0, MAX_AGENTS - working)
            return `HELP asked by ${call.by} for ${call.task}: ${call.why}\n${pieces.map(t => `- ${t.id}${t.kind ? ` (${t.kind})` : ''}: ${t.title}`).join('\n')}\n${room ? `Recruit now: launch ${Math.min(room, pieces.length)} new agent(s), each with the model that fits its piece, the same prompt and a new name.` : `${MAX_AGENTS} agents are already at work: do not launch more, they will take these pieces.`} Then call hive_watch.`
          }
        }
        const asked = hive.traces.find(t => t.type === 'need' && !t.resolved && (!t.told || Date.now() - t.told > GRACE_MS / 2))
        if (asked) {
          const again = asked.told ? 'STILL UNANSWERED. ' : ''
          asked.told = Date.now()
          return `${again}NEED from ${asked.by} (${asked.task ?? '-'}): ${asked.text}\n${asked.by} sees nothing of what you do: you MUST send the answer, with the results if you ran something, using hive_decide(trace=${asked.n}, text=...). Then call hive_watch.`
        }
        const stuck = hive.tasks.find(t => t.status === 'open' && t.failures.length >= 2 && t.reported !== t.failures.length)
        if (stuck) { stuck.reported = stuck.failures.length; return `FAILING: ${stuck.id} was rejected ${stuck.failures.length} times.\n${stuck.failures.join('\n')}\nGuide it with hive_decide, or launch a stronger model. Then call hive_watch.` }
        // A fault reported in passing is nobody's task: shown once more before closing, or it is lost.
        const noted = hive.traces.filter(t => t.type === 'discovery' && !t.resolved).slice(-5).map(t => `- ${t.by}: ${t.text}`).join('\n')
        if (over(hive)) return `ALL DONE: every task is checked.\n${hive.ideas?.length ? `Ideas nobody asked for (do NOT build them; mention the useful ones to the human):\n${hive.ideas.map(i => `- ${i}`).join('\n')}\n` : ''}${noted ? `Reported along the way (if one is a real fault, "reopen" its task before closing; otherwise tell the human):\n${noted}\n` : ''}${hive.tasks.map(t => `${t.id}: ${t.summary ?? t.status} | proof: ${t.proof ?? '-'}`).join('\n')}\nVerify the done criterion (${hive.done}), then close with hive_decide(close=true, ...).`
        // Nobody in the hive can run code: another agent of the same kind would not either, so the orchestrator does.
        const members = Object.entries(hive.agents).filter(([n]) => n !== 'lead')
        if (members.length && members.every(([, a]) => a.cannotRun)) {
          const mine = hive.tasks.filter(t => t.status === 'review' && !t.checker && !t.toLead && !prose(t))
          if (mine.length) {
            for (const t of mine) t.toLead = true
            return `CHECK YOURSELF: no agent here can run commands. Run these together, once, then record each with hive_check(as="lead", task, verdict, evidence, ran). Do not launch another agent for this.\n${mine.map(t => `- ${t.id} (by ${t.author}): ${t.how}`).join('\n')}\nThen call hive_watch.`
          }
        }
        const alive = Object.entries(hive.agents).filter(([, a]) => !a.ended && Date.now() - a.last < LEASE_MS).map(([n]) => n)
        const waiting = hive.tasks.filter(t => t.status === 'review' && !t.checker && !t.toLead && !alive.some(n => canCheck(hive, n, t)))
        const ready = hive.tasks.filter(t => t.status === 'open' && depsDone(hive, t))
        if (hive.ephemeral) {
          // One agent per ready task and per delivery to check, asked for together; asked again if none shows up.
          const asked = hive.wanted ??= {}
          const idle = Object.keys(hive.agents).filter(n => free(hive, n))
          // A checker still around takes the next delivery itself.
          const checkers = Object.keys(hive.agents).filter(n => around(hive, n) && hive.agents[n].checked && !hive.agents[n].built)
          const open = [...ready.filter(t => !(t.reserved && around(hive, t.reserved))), ...hive.tasks.filter(t => t.status === 'review' && !t.checker && !t.toLead && !checkers.some(n => canCheck(hive, n, t)))]
          const due = open.slice(idle.length).filter(t => !(Date.now() - (asked[`${t.id} ${t.status} ${t.failures.length}`] ?? 0) < GRACE_MS * 2))
          // Checkers are not capped: without them the authors would wait for ever.
          const building = hive.tasks.filter(t => t.status === 'claimed').length
          let room = MAX_AGENTS - building
          const wanted = due.filter(t => t.status === 'review' || room-- > 0)
          if (!wanted.length) return null
          for (const t of wanted) asked[`${t.id} ${t.status} ${t.failures.length}`] = Date.now()
          return `LAUNCH ${wanted.length} new agent(s), together, each with the same prompt and a new name:\n${wanted.map(t => `- ${t.status === 'review' ? 'to check' : 'for'} ${t.id}: ${NAMES[targetOf(t)]}`).join('\n')}\nThen call hive_watch.`
        }
        // Ready, but nobody of its tier at work.
        const beyond = alive.length ? ready.filter(t => !alive.some(n => t.reserved === n || fits(hive, n, t))) : []
        if (beyond.length && Date.now() - (hive.asked ?? 0) > GRACE_MS) {
          hive.asked = Date.now()
          for (const t of beyond) t.unmet = (t.unmet ?? 0) + 1
          const tier = targetOf(beyond[0])
          return `LAUNCH one more agent with ${NAMES[tier]}: for ${beyond.filter(t => targetOf(t) === tier).map(t => t.id).join(', ')}. Then call hive_watch.`
        }
        if (Date.now() - hive.created > GRACE_MS && (waiting.length || (!alive.length && ready.length)) && Date.now() - (hive.asked ?? 0) > GRACE_MS) {
          hive.asked = Date.now()
          return `LAUNCH one more agent: ${waiting.length ? `${waiting.map(t => t.id).join(', ')} waits for a checker other than its author, able to run commands` : `${ready.map(t => t.id).join(', ')} ready and nobody working`}. Then call hive_watch.`
        }
        return null
      })
      if (answer) return answer
      if (Date.now() >= end) return with_(id, hive => `QUIET: the agents are working.\n${board(hive)}\nCall hive_watch again.`)
      await pause(1000)
    }
  }

  function decide({ hive: id, text, trace: ref, reopen, drop, close, lesson, tone }) {
    if (agent !== 'orchestrator') throw new Error('reserved to the orchestrator')
    const body = cut(need(text, 'text'), 500)
    return with_(id, hive => {
      if (close && !over(hive)) throw new Error(`not every task is checked or dropped:\n${board(hive)}`)
      const target = ref ? hive.traces.find(t => t.n === Number(ref)) : undefined
      if (ref && !target) throw new Error(`no trace #${ref}`)
      if (target) target.resolved = true
      if (reopen) {
        const t = taskOf(hive, reopen)
        Object.assign(t, { status: 'open', owner: undefined, checker: undefined, failures: [...t.failures, `orchestrator: ${body}`] })
      }
      if (drop) Object.assign(taskOf(hive, drop), { status: 'dropped', owner: undefined, checker: undefined })
      trace(hive, { type: 'decision', tone: toneOf(tone), by: 'orchestrator', task: target?.task ?? reopen ?? drop, text: body })
      say(id, close ? 'resolved' : 'decision', 'orchestrator', toned(tone, body))
      if (close && oneLine(lesson)) addLesson(lesson)
      return close ? 'hive closed' : 'decided'
    })
  }

  const str = description => ({ type: 'string', description })
  const list = (items, description) => ({ type: 'array', items, description })
  const schema = (properties, required) => ({ type: 'object', properties, required })
  const mine = { hive: str('hive id'), as: str('your agent name') }
  const tone = { type: 'string', enum: Object.keys(TRAITS), description: 'how you say it' }

  return {
    hive_create: ['Orchestrator: create a hive: a graph of tasks that agents claim by themselves. Call BEFORE launching them.',
      schema({ title: str('short title'), goal: str('self-contained goal'), done_when: str('checkable completion criterion'),
        tasks: list(schema({ id: str('short id, e.g. parser'), title: str('what to deliver'), level: { type: 'string', enum: Object.keys(LEVELS), description: 'how hard: simple (light models), medium or hard (medium models), expert (very hard only: expert models)' }, kind: { type: 'string', enum: roles.map(r => r.id) }, files: list(str('path'), 'files or folders it writes, relative to the project'), after: list(str('task id'), 'tasks that must be checked first'), criteria: list(str('checkable'), 'acceptance criteria') }, ['id', 'title']), '1 to 20 tasks') },
      ['title', 'goal', 'done_when', 'tasks']), create],
    hive_next: ['Agent: get your next task, or a delivery of another agent to check. Waits (free) until one is ready.',
      schema({ ...mine, model: str('your agent id, as given in your task'), task: str('only when your task names a ticket'), react: str('optional: a quick reaction to what a teammate just did, an emoji then a few words ("👏 Bien joué, sol !")'), react_to: str('that teammate') }, ['hive', 'as']), next],
    hive_signal: ['Agent: leave a trace, or talk with a teammate. discovery: a fact others need; deadend: an approach that fails (needs evidence); need: only the orchestrator can help; ask: a question to a teammate (name it with "to", or give the task or files); objection: a task is wrong (needs task and evidence); reply: answer discussion "ref"; agree: close it with the conclusion; confirm: trace "ref" is right.',
      schema({ ...mine, type: { type: 'string', enum: SIGNALS }, text: str('300 characters max'), files: list(str('path'), 'files it is about'), task: str('task id it is about'), ref: { type: 'integer', description: 'trace number you reply to, agree on or confirm' }, to: str('ask / objection: the agent you talk to'), evidence: str('command and output, or file:line'), points: list(str('a few words'), 'optional, up to 4: the details, shown as bullet points'), tone }, ['hive', 'as', 'type', 'text']), signal],
    hive_listen: ['Agent: wait (free of tokens) for the answer of a teammate.',
      schema({ ...mine, timeout_seconds: { type: 'integer' } }, ['hive', 'as']), listen],
    hive_look: ['Agent: what changed around your task (edits by others, signals, decisions). Call it before touching something shared.',
      schema(mine, ['hive', 'as']), look],
    hive_help: ['Agent: ask for hands. Describe the 1 to 3 pieces you need done by others; the orchestrator recruits agents for them (or give "to" to ask a teammate), and your task comes back to you afterwards. Only when it is worth a new agent.',
      schema({ ...mine, task: str('your task id'), why: str('what you need and why'), subtasks: list(schema({ title: str('one clear result'), level: { type: 'string', enum: Object.keys(LEVELS) }, kind: str('role that fits'), files: list(str('path'), 'files it writes'), criteria: list(str('checkable'), 'acceptance') }, ['title']), '1 to 3'), to: str('a teammate to ask, instead of a new agent'), say: str('one short sentence to your teammates, in your own voice'), points: list(str('a few words'), 'optional, up to 4: the details, shown as bullet points'), tone }, ['hive', 'as', 'task', 'why', 'subtasks']), help],
    hive_done: ['Agent: deliver your task. Another agent will check it.',
      schema({ ...mine, task: str('task id'), summary: str('what you did'), how_to_check: str('command to run or what to read'), checker: str('optional: the teammate you want to check it'), say: str('one short sentence to your teammates, in your own voice'), points: list(str('a few words'), 'optional, up to 4: the details, shown as bullet points'), tone }, ['hive', 'as', 'task', 'summary', 'how_to_check']), finish],
    hive_check: ['Agent: verdict on a delivery of another agent.',
      schema({ ...mine, task: str('task id'), verdict: { type: 'string', enum: ['pass', 'fail', 'cannot_run'] }, evidence: str('what came out, or why it fails'), ran: str('the command you executed; required to pass code'), defects: list(schema({ criterion: { type: 'integer', description: 'number of the criterion it breaks' }, fault: str('what is wrong') }, ['criterion', 'fault']), 'on a pass: small faults that break a criterion, each becomes a task'), ideas: list(str('one idea'), 'improvements nobody asked for: reported to the human, not built'), say: str('one short sentence to your teammates, in your own voice'), points: list(str('a few words'), 'optional, up to 4: the details, shown as bullet points'), tone }, ['hive', 'as', 'task', 'verdict', 'evidence']), check],
    hive_watch: ['Orchestrator: wait (free of tokens) until the hive needs you: arbitration, a need, repeated failure, a missing agent, or all done.',
      schema({ hive: str('hive id') }, ['hive']), watch],
    hive_decide: ['Orchestrator: settle something. Optionally resolve a trace, reopen or drop a task, or close the finished hive.',
      schema({ hive: str('hive id'), text: str('the decision, short'), trace: { type: 'integer' }, reopen: str('task id'), drop: str('task id'), close: { type: 'boolean' }, lesson: str('when closing: one thing to do or avoid next time, given to the next hives of the project'), tone }, ['hive', 'text']), decide],
  }
}
