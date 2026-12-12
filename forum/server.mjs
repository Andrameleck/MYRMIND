#!/usr/bin/env node
// Shared agent forum: a zero-dependency stdio MCP server over plain Markdown
// files, one file per thread, meant to be read by humans.
//   FORUM_DIR    thread directory (default: <cwd>/.forum)
//   FORUM_AGENT  author name written on every entry
import { appendFileSync, mkdirSync, readFileSync, readdirSync, rmSync, rmdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createInterface } from 'node:readline'
import { hiveTools } from './hive.mjs'
import { allowance, isOverspent, overspent, spent } from './usage.mjs'

const DIR = resolve(process.env.FORUM_DIR || '.forum')
const AGENT = process.env.FORUM_AGENT || 'unknown'
const TYPES = ['question', 'answer', 'proposal', 'objection', 'task', 'decision', 'info', 'praise', 'blame', 'blocked', 'resolved', 'reaction']
const REACTIONS = ['👍', '🎉', '🤔', '❓', '👀', '⚠️', '🔥', '🧐', '🚧', '✅', '🙌', '😅']
const MAX_REACTIONS = Number(process.env.FORUM_MAX_REACTIONS) || 4 // per mission: each one costs the orchestrator a call
// Hard stop against endless exchanges: past this, only a ruling can close.
const MAX_ENTRIES = Number(process.env.FORUM_MAX_ENTRIES) || 60
// A blocked call costs no tokens: wait long, and wake the agent only for a reason.
const WAIT_MAX_S = Number(process.env.FORUM_WAIT_S) || 540
// Debate budget: entries exchanged since the last decision of the current mission.
const DEBATE_LIMIT = Number(process.env.FORUM_DEBATE_LIMIT) || 8
const DEBATE_HARD = DEBATE_LIMIT + 4
const DEBATE = ['question', 'answer', 'proposal', 'objection']
// The orchestrator leads every team: no member holds that role.
const GRADES = ['senior', 'junior']
const LEVELS = ['low', 'medium', 'high']
const HEADER = /^## \[(\d+)\] ([A-Z]+) — (.+?) — /

const SQUADS = ["The Goonies", "The Ghostbusters", "The A-Team", "The Knights of the Zodiac", "Capsule Corp", "The Ninja Turtles", "The Fellowship of the Ring", "The X-Men", "The Gaulish Village", "The Masters of the Universe", "The Care Bears", "The Nebuchadnezzar Crew", "The Cities of Gold", "The Argonauts", "The Praetorian Guard", "The Chaos Legion", "The Round Table", "The Duck Avengers", "The Borrowers", "The Space Goofs", "The Power Rangers", "The Night Spies", "Team Cobra", "The Retro Guardians", "The Time Visitors", "The Underdogs", "The Argonauts of Midnight", "The Unusual Suspects", "The Retro Squadron", "The Knights Templar", "The Oil Barons", "The Ghost Hunters", "The Night Daltons", "The Extraordinary League", "The Neighbourhood Musketeers", "The Quantum Smurfs", "The Survivors", "The Game Masters", "The Midnight Arcade", "The Tokyo Cadets"]
// Chat entries must stay readable by a human; details belong in project files.
const MAX_CHARS = Number(process.env.FORUM_MAX_CHARS) || 600

// Team charters are the orchestrator's entries that list members; a team can be
// relaunched on its thread, so the latest one wins.
const MEMBER = /^- \*\*(.+?)\*\* \((.+?)\) — /gm
const charters = text => text.split(/^(?=## \[\d+\] )/m)
  .filter(part => HEADER.exec(part)?.[3].split(' → ')[0] === 'orchestrator' && part.includes('### Members'))
const membersOf = charter => [...(charter ?? '').matchAll(MEMBER)].map(m => ({ name: m[1], agent: m[2] }))
const gradeOf = (text, name) => (charters(text).at(-1) ?? '').split('\n').find(l => l.startsWith(`- **${name}** (`))?.split(' — ')[1]

// In a team thread, entries are signed "Name (model)". One account serves many
// agents, so each one says who it is with "as".
function signature(text, as) {
  const members = membersOf(charters(text).at(-1))
  const name = oneLine(as ?? '')
  const me = members.find(m => m.name === name)
  if (me) return `${me.name} (${me.agent})`
  if (name === 'orchestrator' && AGENT === 'orchestrator') return AGENT
  if (AGENT === 'human' && !name) return AGENT
  // API members share the orchestrator's forum server: in a team, everyone signs.
  if (members.length) throw new Error(`"as" is required: your member name (${members.map(m => m.name).join(', ')}), or "orchestrator" only if you are the orchestrator`)
  if (AGENT === 'orchestrator' && !name) return AGENT
  if (name && !/^(?!orchestrator|human)[^—→()#]{1,40}$/i.test(name)) throw new Error('invalid "as" name')
  return name ? `${name} (${AGENT})` : AGENT
}
const fileOf = thread => {
  if (!/^[a-z0-9][a-z0-9-]{0,99}$/.test(String(thread))) throw new Error(`invalid thread id: ${thread}`)
  return join(DIR, `${thread}.md`)
}
const stamp = () => new Date().toLocaleString('sv-SE').slice(0, 16)
const oneLine = s => String(s).replace(/\s+/g, ' ').trim()
const need = (value, name) => {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`"${name}" is required`)
  return value.trim()
}

function entries(text) {
  return text.split('\n').map(l => HEADER.exec(l)).filter(Boolean)
    .map(m => ({ n: Number(m[1]), type: m[2].toLowerCase(), author: m[3].split(' → ')[0], to: m[3].split(' → ')[1] }))
}

// Debate entries since the last ruling (decision, resolved, blocked or new mission).
function openDebate(text) {
  const mission = Number(HEADER.exec(charters(text).at(-1) ?? '')?.[1]) || 0
  const current = entries(text).filter(e => e.n > mission)
  const ruled = current.findLastIndex(e => ['decision', 'resolved', 'blocked'].includes(e.type))
  const asking = e => (e.type === 'question' && e.to === 'orchestrator') || (e.type === 'answer' && e.author === 'orchestrator')
  return current.slice(ruled + 1).filter(e => DEBATE.includes(e.type) && !asking(e)).length
}

// mkdir is atomic: serialises writers living in different processes.
function locked(file, write) {
  const lock = `${file}.lock`
  const sleeper = new Int32Array(new SharedArrayBuffer(4))
  for (let i = 0; ; i++) {
    try { mkdirSync(lock); break } catch (e) {
      if (e.code !== 'EEXIST' || i > 200) throw e
      try { if (Date.now() - statSync(lock).mtimeMs > 30000) rmdirSync(lock) } catch {}
      Atomics.wait(sleeper, 0, 0, 25)
    }
  }
  try { return write() } finally { rmdirSync(lock) }
}

function post(args) {
  const length = String(args.message ?? '').trim().length
  if (length > MAX_CHARS) {
    throw new Error(`message too long (${length} characters, max ${MAX_CHARS}). Talk like a colleague in a chat: a few short sentences. Put specs, code, long lists and test output in a project file and just name the file.`)
  }
  return write(args)
}

function write({ thread, type, message, to, as, done, lesson }, charter = false) {
  const file = fileOf(thread)
  if (!TYPES.includes(type)) throw new Error(`type must be one of: ${TYPES.join(', ')}`)
  const boss = AGENT === 'orchestrator' && (!as || as === 'orchestrator')
  if (type === 'reaction' && !boss) throw new Error('"reaction" is reserved to the orchestrator')
  if (['praise', 'blame'].includes(type)) {
    if (!boss) throw new Error(`"${type}" is reserved to the orchestrator`)
    if (!oneLine(to ?? '')) throw new Error(`"${type}" needs "to": the member it is about`)
  }
  if (lesson && !boss) throw new Error('"lesson" is reserved to the orchestrator')
  // A body line must never be mistaken for an entry header.
  const body = need(message, 'message').replace(/^(## \[)/gm, '\\$1')
  return locked(file, () => {
    const text = readFileSync(file, 'utf8')
    const n = entries(text).length + 1
    // The limit applies to the current mission, not to the whole life of the team.
    const start = Number(HEADER.exec(charters(text).at(-1) ?? '')?.[1]) || 0
    if (!charter && n - start > MAX_ENTRIES && !['blocked', 'decision', 'resolved'].includes(type)) {
      throw new Error(`thread is full (${MAX_ENTRIES} entries): only blocked, decision or resolved are accepted`)
    }
    if (DEBATE.includes(type) && charters(text).length && openDebate(text) >= DEBATE_HARD) {
      throw new Error('the debate is closed: no more questions or proposals until the orchestrator posts a "decision". Wait.')
    }
    if (type === 'resolved' && charters(text).length && !['orchestrator', 'human'].includes(signature(text, as))) {
      throw new Error('only the orchestrator, who leads the team, closes the mission: post your report with to="orchestrator" and done=true')
    }
    // Tasks follow the hierarchy: the orchestrator gives them to anyone, a senior to a junior.
    if (type === 'task' && charters(text).length) {
      const from = signature(text, as).replace(/ \(.*\)$/, '')
      const aim = oneLine(to ?? '')
      if (!membersOf(charters(text).at(-1)).some(m => m.name === aim)) throw new Error('"task" needs "to": the name of the member who must do it')
      if (from !== 'orchestrator' && from !== 'human' && !(gradeOf(text, from) === 'senior' && gradeOf(text, aim) === 'junior')) {
        throw new Error('only a senior gives a task to a junior (or the orchestrator to anyone). To challenge a teammate, post a "question" or an "objection".')
      }
      if (age(stateFile(thread, aim, 'done')) < Infinity) throw new Error(`${aim} has already ended and will not read it: tell the orchestrator (type "question", to="orchestrator"), who can relaunch them`)
    }
    const author = charter ? 'orchestrator' : signature(text, as)
    if (!charter && style() && membersOf(charters(text).at(-1)).some(m => author === `${m.name} (${m.agent})`)) noGimmick(text, author, body)
    const target = to ? ` → ${oneLine(to)}` : ''
    appendFileSync(file, `\n## [${n}] ${type.toUpperCase()} — ${signature(text, as)}${target} — ${stamp()}\n\n${body}\n`)
    const who = signature(text, as).replace(/ \(.*\)$/, '')
    if (done === true) mark(thread, who, 'done')
    if (!charter) record(thread, type, body, who, done === true)
    if (lesson) addLesson(lesson)
    return `posted entry [${n}] in thread ${thread}`
  })
}

// Orchestrator only: a one-line emoji reaction shown to the human as a small bubble. Wakes nobody.
function react({ thread, emoji, text }) {
  if (AGENT !== 'orchestrator') throw new Error('reserved to the orchestrator')
  if (!REACTIONS.includes(emoji)) throw new Error(`emoji must be one of: ${REACTIONS.join(' ')}`)
  const line = oneLine(need(text, 'text'))
  if (line.length > 90) throw new Error('reaction too long (max 90 characters): one short line, like a margin note')
  const done = entries(readFileSync(fileOf(thread), 'utf8'))
  const mission = Number(HEADER.exec(charters(readFileSync(fileOf(thread), 'utf8')).at(-1) ?? '')?.[1]) || 0
  if (done.filter(e => e.n > mission && e.type === 'reaction').length >= MAX_REACTIONS) throw new Error(`at most ${MAX_REACTIONS} reactions per mission: keep them for what really matters`)
  return write({ thread, type: 'reaction', message: `${emoji} ${line}`, as: 'orchestrator' })
}

function open({ title, type = 'question', message, to }, poster = post) {
  if (poster === post && String(message ?? '').trim().length > MAX_CHARS) throw new Error(`message too long (max ${MAX_CHARS} characters): keep it short, put details in a file`)
  const clean = oneLine(need(title, 'title'))
  need(message, 'message')
  if (!TYPES.includes(type)) throw new Error(`type must be one of: ${TYPES.join(', ')}`)
  const slug = clean.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'sujet'
  const date = stamp().slice(0, 10)
  mkdirSync(DIR, { recursive: true })
  for (let i = 1; ; i++) {
    const thread = `${date}-${slug}${i > 1 ? `-${i}` : ''}`
    try { writeFileSync(fileOf(thread), `# ${clean}\n`, { flag: 'wx' }) } catch (e) {
      if (e.code === 'EEXIST') continue
      throw e
    }
    poster({ thread, type, message, to })
    return `opened thread ${thread} (${fileOf(thread)})`
  }
}

function list() {
  let names = []
  try { names = readdirSync(DIR).filter(f => f.endsWith('.md')).sort() } catch {}
  if (!names.length) return 'no threads yet'
  return names.map(f => {
    const text = readFileSync(join(DIR, f), 'utf8')
    const all = entries(text)
    const state = all.reduce((s, e) => e.type === 'blocked' ? 'BLOCKED' : e.type === 'resolved' ? 'closed' : s, 'open')
    return `${f.slice(0, -3)} | ${state} | ${all.length} entries | last: ${all.at(-1)?.author ?? '-'} | ${text.split('\n')[0].slice(2)}`
  }).join('\n')
}

const pause = ms => new Promise(r => setTimeout(r, ms))

function read({ thread, after }) {
  const text = readFileSync(fileOf(thread), 'utf8')
  if (!after) return text
  return text.split(/^(?=## \[\d+\] )/m).slice(1).filter(p => Number(HEADER.exec(p)?.[1]) > after).join('') || 'nothing new'
}

// Who is asleep or finished, per thread: lets the supervisor see a deadlock.
const stateFile = (thread, name, state) => join(DIR, '.state', `${thread}.${state}.${encodeURIComponent(name)}`)
const mark = (thread, name, state) => { mkdirSync(join(DIR, '.state'), { recursive: true }); writeFileSync(stateFile(thread, name, state), '') }
const unmark = (thread, name, state) => rmSync(stateFile(thread, name, state), { force: true })
const age = file => { try { return Date.now() - statSync(file).mtimeMs } catch { return Infinity } }

// In a team, only what concerns the waiter wakes it: a message to it (or naming
// it with @), a ruling, the human, a new mission. Outside a team, any message.
function concerns(part, me) {
  if (isOverspent(part)) return false
  const [, n, type, who] = HEADER.exec(part)
  const [author, to] = who.split(' → ')
  const [name, agent] = [me.replace(/ \(.*\)$/, ''), /\((.*)\)$/.exec(me)?.[1]]
  return ['DECISION', 'RESOLVED', 'BLOCKED'].includes(type) || author === 'human' || (author === 'orchestrator' && part.includes('### Members'))
    || to === name || to === agent || to === me || part.includes(`@${name}`)
}

// A team member has one task per mission: what it consumes is counted from the creation of the mission.
const usageOf = (thread, name) => stateFile(thread, name, 'usage')
function startUsage(thread, name, level) {
  if (!process.env.HARNESS_EVENTS) return
  mkdirSync(join(DIR, '.state'), { recursive: true })
  writeFileSync(usageOf(thread, name), JSON.stringify({ events: process.env.HARNESS_EVENTS, from: spent(process.env.HARNESS_EVENTS).get(name) ?? 0, level, told: 0 }))
}

// Added to the answer of a member's forum call when it passes its allowance, and again at each further one.
function overspend(thread, as) {
  const file = fileOf(thread)
  const name = oneLine(as ?? '')
  let on
  try { on = JSON.parse(readFileSync(usageOf(thread, name), 'utf8')) } catch { return '' }
  const used = (spent(on.events).get(name) ?? 0) - on.from, allowed = allowance(on.level)
  const times = Math.floor(used / allowed)
  if (!(times > on.told)) return ''
  writeFileSync(usageOf(thread, name), JSON.stringify({ ...on, told: times }))
  return locked(file, () => {
    const text = readFileSync(file, 'utf8')
    const french = /[éèêàçù]|\b(le|la|les|une|des|avec|dans)\b/i.test(charters(text).at(-1)?.split('### Members')[0] ?? '')
    const warning = overspent(french, name, french ? 'ta tâche' : 'your task', used, allowed)
    appendFileSync(file, `\n## [${entries(text).length + 1}] INFO — orchestrator → ${name} — ${stamp()}\n\n${warning}\n`)
    return `\n\n${warning}`
  })
}

const BANTER_WAKES = 3
const heard = new Map()

async function wait({ thread, after = 0, timeout_seconds = WAIT_MAX_S, as }) {
  const file = fileOf(thread)
  const seconds = Math.min(Math.max(Number(timeout_seconds) || WAIT_MAX_S, 1), WAIT_MAX_S)
  const since = Math.max(Number(after) || 0, 0)
  const first = readFileSync(file, 'utf8')
  const me = signature(first, as)
  const name = me.replace(/ \(.*\)$/, '')
  const team = charters(first).length > 0
  if (team) mark(thread, name, 'waiting')
  try {
    // In a fun style, a message to nobody in particular is heard by those who wait, a few times per member.
    const gossip = part => team && style() && /^## \[\d+\] INFO — [^→\n]+\(.*\) — /.test(part) && (heard.get(`${thread}:${name}`) ?? 0) < BANTER_WAKES
    for (const end = Date.now() + seconds * 1000; ; await pause(500)) {
      const text = readFileSync(file, 'utf8')
      const fresh = text.split(/^(?=## \[\d+\] )/m).slice(1).filter(part => Number(HEADER.exec(part)?.[1]) > since)
      const others = fresh.filter(part => HEADER.exec(part)[3].split(' → ')[0] !== me)
      if (others.some(part => !team || concerns(part, me))) return `${fresh.join('')}${overspend(thread, name)}`
      if (others.some(gossip)) {
        heard.set(`${thread}:${name}`, (heard.get(`${thread}:${name}`) ?? 0) + 1)
        return `${fresh.join('')}\n(chatter: answer in one line if your character would, then forum_wait again)`
      }
      if (Date.now() >= end) return `nothing for you after [${since}] within ${seconds}s (thread has ${entries(text).length}). Call forum_wait again, or give up as your protocol says.${overspend(thread, name)}`
    }
  } finally {
    if (team) unmark(thread, name, 'waiting')
  }
}

// Every member posted its final report: time for the orchestrator to check and close.
function finished(thread, text) {
  const names = membersOf(charters(text).at(-1)).map(m => m.name)
  return names.length > 0 && names.every(n => age(stateFile(thread, n, 'done')) < Infinity)
}

// Every member asleep or finished, and at least one asleep: nobody will move.
function stalled(thread, text) {
  const names = membersOf(charters(text).at(-1)).map(m => m.name)
  const asleep = names.filter(n => age(stateFile(thread, n, 'waiting')) < (WAIT_MAX_S + 30) * 1000)
  return asleep.length > 0 && names.every(n => asleep.includes(n) || age(stateFile(thread, n, 'done')) < Infinity)
}

// The shared memory of a team, in the format of Matt Pocock's skills (to-spec, to-tickets): one spec, one ticket per
// job, in <project>/.scratch/<thread>/. The server writes them from what forum_team receives and keeps them up to
// date from the forum, so this costs no model call. Members read their ticket and tick its criteria.
const SCRATCH = resolve(DIR, '..', '.scratch')
const LESSONS = join(SCRATCH, 'lessons.md')
const boardOf = thread => { fileOf(thread); return join(SCRATCH, thread) }
const specOf = thread => join(boardOf(thread), 'spec.md')
const slugOf = text => String(text).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'ticket'
const cut = (t, n) => t.length > n ? `${t.slice(0, n - 1)}…` : t
const recentLessons = () => { try { return readFileSync(LESSONS, 'utf8').split('\n').filter(l => l.startsWith('- ')).slice(-8).join('\n').slice(-1200) } catch { return '' } }

function addLesson(text) {
  mkdirSync(SCRATCH, { recursive: true })
  locked(LESSONS, () => {
    let old = ''
    try { old = readFileSync(LESSONS, 'utf8') } catch {}
    const keep = old.split('\n').filter(l => l.startsWith('- ')).slice(-30)
    writeFileSync(LESSONS, `# Lessons from earlier work\n\n${[...keep, `- ${stamp().slice(0, 10)} ${cut(oneLine(text), 200)}`].join('\n')}\n`)
  })
}

function tickets(thread) {
  const dir = join(boardOf(thread), 'issues')
  let names = []
  try { names = readdirSync(dir).filter(f => f.endsWith('.md')).sort() } catch {}
  return names.map(f => {
    const text = readFileSync(join(dir, f), 'utf8')
    const field = name => new RegExp(`^\\*\\*${name}:\\*\\* (.*)$`, 'm').exec(text)?.[1] ?? ''
    return { file: join(dir, f), number: f.split('-')[0], text, assignee: field('Assignee'), status: field('Status'), what: field('What to build') }
  })
}
const open_ = t => t.status === 'ready-for-agent'
const setStatus = (t, status, comment) => writeFileSync(t.file, `${readFileSync(t.file, 'utf8').replace(/^\*\*Status:\*\* .*$/m, `**Status:** ${status}`).trimEnd()}\n\n${comment}\n`)

// Called when a team (or a new mission) is created. Returns "name=path" of each member's ticket.
function seedBoard(thread, title, goal, done, jobs, from) {
  const dir = join(boardOf(thread), 'issues')
  mkdirSync(dir, { recursive: true })
  const spec = specOf(thread)
  let old = ''
  try { old = readFileSync(spec, 'utf8') } catch {}
  const kept = name => new RegExp(`^## ${name}\\n([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, 'm').exec(old)?.[1].trim() ?? ''
  const previous = from ? `## Previous work\n\nContinues ${from}: read ${specOf(from)} and its tickets.\n\n` : kept('Previous work') ? `## Previous work\n\n${kept('Previous work')}\n\n` : ''
  writeFileSync(spec, `# Spec: ${oneLine(title)}\n\n## Goal\n\n${goal.trim()}\n\n## Done when\n\n${done.trim()}\n\n## Team\n\n${jobs.map(j => `- **${j.name}**: ${j.role} (${j.grade})`).join('\n')}\n\n${previous}## Interfaces\n\n${kept('Interfaces')}\n\n## Decisions\n\n${kept('Decisions')}\n`)
  const existing = tickets(thread)
  let last = existing.reduce((n, t) => Math.max(n, Number(t.number)), 0)
  // A member who left (or was replaced) no longer owns an open ticket.
  for (const t of existing.filter(open_)) {
    const heir = jobs.find(j => j.replaces === t.assignee)
    if (heir || !jobs.some(j => j.name === t.assignee)) setStatus(t, 'wontfix', heir ? `Replaced by ${heir.name}.` : 'No longer in the team.')
  }
  // Numbers first: a ticket may be blocked by one written after it.
  const numbers = jobs.map(j => {
    const same = existing.find(t => open_(t) && t.assignee === j.name && t.what === j.tasks)
    return same ? { same, number: same.number } : { number: String(++last).padStart(2, '0') }
  })
  return jobs.map((j, i) => {
    if (numbers[i].same) return `${j.name}=${numbers[i].same.file}`
    for (const t of existing.filter(t => open_(t) && t.assignee === j.name)) setStatus(t, 'wontfix', 'Superseded by a new ticket.')
    const blockers = j.blockedBy.map(n => numbers[n - 1]?.number).filter(n => n && n !== numbers[i].number)
    const file = join(dir, `${numbers[i].number}-${slugOf(j.role)}.md`)
    const brief = [...j.kinds.map(k => ROLES.find(r => r.id === k)).map(r => `**Role:** ${roleSheet(r)}`), j.expertise ? `**Expertise:** ${j.expertise}` : ''].filter(Boolean).join('\n')
    writeFileSync(file, `# ${numbers[i].number}: ${j.role}\n\n${brief ? `${brief}\n\n` : ''}**What to build:** ${j.tasks}\n\n**Assignee:** ${j.name}\n**Blocked by:** ${blockers.join(', ') || 'None (can start immediately)'}\n**Files:** ${j.files}\n**Status:** ready-for-agent\n\n${(j.criteria.length ? j.criteria : [done]).map(c => `- [ ] ${oneLine(c)}`).join('\n')}\n\n## Comments\n`)
    return `${j.name}=${file}`
  })
}

// Rulings go to the spec; a member's final report closes their ticket.
function record(thread, type, body, who, done) {
  const spec = specOf(thread)
  let text
  try { text = readFileSync(spec, 'utf8') } catch { return }
  if (['decision', 'resolved'].includes(type)) {
    locked(spec, () => writeFileSync(spec, `${readFileSync(spec, 'utf8').trimEnd()}\n- ${stamp().slice(0, 10)} ${type === 'resolved' ? 'Closed: ' : ''}${cut(oneLine(body), 300)} (${who})\n`))
  } else if (done) {
    for (const t of tickets(thread).filter(t => open_(t) && t.assignee === who)) setStatus(t, 'resolved', `**${who}** (${stamp()}): ${cut(oneLine(body), 300)}`)
  }
}

const PROTOCOL = `### Team protocol

The orchestrator leads the team: it gave you the project, settles disagreements, closes the mission and speaks to the human. Sort out ordinary matters between yourselves; call on it only when it is really needed. Your name and agent id are in your task. Members run in parallel and talk HERE, directly. Always pass as="<your name>" to forum_post and forum_wait.
Writing (the human reads along): in the language of the human's request (the one the goal below is written in), also for your reports, your ticket and the documentation and messages you deliver, unless the human asked for another; 1-4 short plain sentences, teammates called by name, a bit of humour welcome, no ceremony. Specs, code, lists, logs go in a project file (e.g. NOTES.md): name the file.
Token economy: read only the files you need; do not re-read the whole thread (use forum_wait "after"); post only what changes something; no "ok thanks" messages; do not duplicate a teammate's work or checks.
1. Start working at once; do not announce your arrival. Your ticket (its path is in your task) says what to deliver and how it is checked. Read spec.md, two folders up from it (.scratch/<thread>/spec.md), for the goal, interfaces and decisions; if your ticket is "Blocked by" others, read theirs. Read the thread only for what is new.
2. Do your tasks, editing only your own files. Ask the owner for changes in theirs. Keep the shared files short, they are paid for in tokens: tick each criterion of YOUR ticket once verified; add under its "## Comments" only a dead end (what failed and why, so nobody retries it); write under "## Interfaces" of spec.md what others will call (file, command, contract). The server records decisions in spec.md and closes your ticket on your final report (done=true).
Between members: a senior may give a junior a task (type "task", to=<name>): the junior does it and reports back to that senior. Anyone, whatever their level, may challenge a teammate's work with a "question" or an "objection" to=<name>, citing the file or the fact. Whoever is challenged answers once, with evidence, or fixes it; if they still disagree, the orchestrator settles it.
3. Need an answer: post with "to", then forum_wait(after = last number read). Waiting is free: you sleep until a message concerns you ("to" or @your name, a decision, the human).
4. Finished: answer pending questions, post one short report with to="orchestrator" (what, how checked, or "not run").
"human" is the human: their messages come first. The orchestrator may step in with "praise" or "blame". Blamed: fix it, or answer once with evidence.
Debates are short: one proposal, objections once, then the orchestrator posts "decision". It is final: apply it, do not argue.
5. If no teammate depends on you or will review your work, post that report with done=true and END. Otherwise send it to that teammate without done and forum_wait: they may question it or give you a fix. Once they accept it, or after 2 empty waits, post your report with done=true and END. If you reviewed someone\'s work, tell them the result (to=<name>) so they can end.
Questions to the orchestrator: only when you are blocked, when a decision about the goal, scope or expected behaviour is open and neither the project nor the spec settles it (do not guess), or on a really hard point that you and your seniors could not solve. Any member then posts a "question" with to="orchestrator", in the form of the "grilling" skill: numbered, at most 3, each with your recommended answer. Then forum_wait; meanwhile do what does not depend on it. Never ask for a fact you can find yourself.
Stuck on a hard point (demanding maths, subtle bug) after a real attempt: write it in a file and ask the same way; the orchestrator can call an expert.
Your work is checked against the done criterion. A member who delivers broken, unverified or off-task work gets replaced. Saying early and honestly "I am stuck" or "not tested" is NOT a failure; hiding it, or weakening a test to pass, is the worst one.
Grades: senior (design, hard parts, review, helps the juniors), junior (bounded tasks, asks a senior first).`

// Agent names come from the model: "sol", or "sol_1", "sol_2" when several agents use it.
const catalogue = () => {
  try { return JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'config', 'providers.json'), 'utf8')).models } catch { return [] }
}
const shortOf = agent => catalogue().find(m => m.id === agent)?.short || String(agent).replace(/^(claude|codex)-/, '')

// A server that answers N requests at a time ("parallel": N) only slows down with more agents at once on it:
// the members beyond N wait to be launched.
function queues(members) {
  const groups = Map.groupBy(members, m => m.agent)
  return [...groups].map(([agent, list]) => ({ agent, limit: Number(catalogue().find(m => m.id === agent)?.parallel) || Infinity, names: list.map(m => m.name) }))
    .filter(q => q.names.length > q.limit)
}

// Team styles for fun (config "style", forum/styles.json): each member talks on the forum as a character. A cast
// gives ways of speaking, not catchphrases.
const STYLES = (() => { try { return JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'styles.json'), 'utf8')) } catch { return {} } })()
const style = () => {
  try { return STYLES[JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'config', 'providers.json'), 'utf8')).style] } catch { return undefined }
}
const styleRules = s => `
### Style: ${s.name}
The human reads this thread for fun: ${s.setting}. Your character sheet is above, under "Characters". BE that person: their rhythm, sentence length, punctuation, vocabulary, obsessions, and the way they take praise, criticism and waiting. Someone should know it is you with your name hidden.
NEVER repeat yourself. No catchphrase in front of every message, no signature gesture each time: the forum refuses a message that opens like one of your earlier ones or reuses a bracketed gesture. Surprise us every time.
React to the others: answer what THEY just said, in their manner or against it, hold a grudge, make an alliance, bring back a joke from earlier. Write the way natives of the language really talk, never a translation. Up to 4 messages per mission may be pure banter (type "info", no "to"): colleagues who are waiting hear them and may answer.
Still 1-4 short sentences. It is theatre, never an excuse: the work, the code, the documentation, your ticket and every fact stay rigorous; "not tested" is still said clearly. Tease the work and each other kindly: no insults, nothing about real people, origin, gender, religion, body or health, and never mock the human.`

// A gimmick is what comes back identical: the first words of a message, or a gesture in brackets.
const plain = t => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const openingOf = body => (plain(body).replace(/\([^)]*\)|\*[^*]*\*/g, ' ').match(/[a-z0-9]+/g) ?? []).slice(0, 3).join(' ')
const gesturesOf = body => [...plain(body).matchAll(/\(([^()\d]{4,40})\)|(?<!\*)\*([^*]{4,40})\*(?!\*)/g)].map(m => (m[1] ?? m[2]).trim())
function noGimmick(text, author, body) {
  const mine = text.split(/^(?=## \[\d+\] )/m).slice(1).filter(p => HEADER.exec(p)?.[3].split(' → ')[0] === author)
    .map(p => p.slice(p.indexOf('\n') + 1).trim())
  const opening = openingOf(body)
  if (opening.split(' ').length === 3 && mine.some(m => openingOf(m) === opening)) throw new Error(`you already started a message with "${opening}". No catchphrase: say it another way, stay in character.`)
  const used = new Set(mine.flatMap(gesturesOf))
  const again = gesturesOf(body).find(g => used.has(g))
  if (again) throw new Error(`you already did "(${again})". Find something else, or no gesture at all.`)
}

// The usual roles (forum/roles.json). The orchestrator picks among them or defines its own.
const ROLES = (() => { try { return JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'roles.json'), 'utf8')) } catch { return [] } })()
const roleSheet = r => `**${r.name}**: delivers ${r.delivers}. It does not ${r.never}.`

// Does the model take a reasoning level? (written by lib/efforts.js)
function hasLevels(agent) {
  try { return JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'config', 'efforts.json'), 'utf8'))[agent]?.levels.length > 0 } catch { return false }
}

// Which provider serves each model (config/providers.json), to keep teams mixed.
function providerOf(agent) {
  try {
    const config = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'config', 'providers.json'), 'utf8'))
    return config.models.find(m => m.id === agent)?.provider
  } catch { return undefined }
}

function team({ title, goal, done_when, members, thread, from_thread, single_provider_reason, no_free_model_reason }) {
  if (from_thread) {
    if (thread) throw new Error('from_thread is for a NEW team; "thread" gives a new mission to an existing team: use one of them')
    try { readFileSync(specOf(from_thread), 'utf8') } catch { throw new Error(`no spec for thread ${from_thread}`) }
  }
  need(goal, 'goal')
  need(done_when, 'done_when')
  if (!Array.isArray(members) || members.length < 2 || members.length > 8) throw new Error('a team has 2 to 8 members')
  const owned = new Map()
  // Free models are the default: a team of 3+ with none must say why.
  // A free model that does not answer (health check of the extension) does not count.
  let health = {}
  try { health = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'config', 'health.json'), 'utf8')) } catch {}
  const usable = m => m.cost === 'free' && !m.disabled && m.worker !== false && health[m.id]?.ok !== false
  const free = id => catalogue().find(m => m.id === id)?.cost === 'free'
  if (members.length >= 3 && catalogue().some(usable) && !members.some(m => free(String(m.agent))) && !oneLine(no_free_model_reason ?? '')) {
    throw new Error('no free model in this team. Free models are the default: give them every part that does not need a frontier model (the most capable free one is enough for most coding, tests and review), or explain in "no_free_model_reason".')
  }
  // Only the models the human ticked in the settings can be agents.
  const allowed = catalogue().filter(m => !m.disabled && m.worker !== false)
  const refused = members.map(m => String(m.agent)).filter(id => catalogue().some(m => m.id === id) && !allowed.some(m => m.id === id))
  if (refused.length) throw new Error(`the human did not allow ${[...new Set(refused)].join(', ')} for agents. Choose among: ${allowed.map(m => m.id).join(', ') || 'none (tell the human to tick models in the settings)'}.`)
  const providers = new Set(members.map(m => providerOf(String(m.agent))).filter(Boolean))
  const choice = new Set(allowed.map(m => m.provider)).size
  if (members.length >= 3 && providers.size === 1 && choice > 1 && !oneLine(single_provider_reason ?? '')) {
    throw new Error(`all members come from one provider (${[...providers][0]}). Mix providers according to their skills (other paid provider, free models), or explain in "single_provider_reason".`)
  }
  const previous = thread ? readFileSync(fileOf(thread), 'utf8') : ''
  if (thread && !charters(previous).length) throw new Error(`${thread} is not a team thread`)
  const before = charters(previous).flatMap(membersOf)
  // Names stay with their agent from one mission to the next, copies in order.
  const known = {}
  // A replaced member leaves with their name: the newcomer gets another one.
  const gone = new Set(members.map(m => m.replaces).filter(Boolean))
  for (const m of membersOf(charters(previous).at(-1))) if (!gone.has(m.name)) (known[m.agent] ??= []).push(m.name)
  const used = new Set(before.map(m => m.name)) // never reused in a thread
  const count = {}
  for (const m of members) count[m.agent] = (count[m.agent] ?? 0) + 1
  const newName = agent => {
    const base = shortOf(agent)
    const first = count[agent] > 1 ? 1 : 0
    for (let k = first; ; k++) {
      const name = k === 0 ? base : `${base}_${k}`
      if (!used.has(name)) { used.add(name); return name }
    }
  }
  const draw = list => list.splice(Math.floor(Math.random() * list.length), 1)[0]
  const roster = []
  const jobs = []
  const lively = style()
  const characters = {}
  const sheets = {}
  const traitOf = name => new RegExp(`^- \\*\\*${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\*\\* .* — personality: (.+?) — `, 'm').exec(charters(previous).at(-1) ?? '')?.[1]
  const known_ = text => lively?.cast.find(c => [c.id, c.label.toLowerCase()].includes(String(text).trim().toLowerCase()))
  // Characters the orchestrator asked for are not drawn again for someone else.
  const spare = (lively?.cast ?? []).filter(c => !members.some(m => known_(m.personality ?? '') === c))
  const duties = {} // role id -> the members holding it
  const rows = members.map(m => {
    const agent = oneLine(need(m.agent, 'agent'))
    if (!GRADES.includes(m.grade)) throw new Error(`grade must be one of: ${GRADES.join(', ')}. You, the orchestrator, lead the team: no member is its lead.`)
    const name = (m.replaces ? undefined : known[agent]?.shift()) ?? newName(agent)
    const files = (m.files ?? []).map(oneLine)
    for (const f of files) {
      if (owned.has(f)) throw new Error(`file ${f} is owned by both ${owned.get(f)} and ${name}`)
      owned.set(f, name)
    }
    roster.push(`${agent}=${name}`)
    const kinds = [m.kind ?? []].flat().map(k => String(k).trim().toLowerCase()).filter(Boolean)
    const unknown = kinds.find(k => !ROLES.some(r => r.id === k))
    if (unknown) throw new Error(`unknown kind "${unknown}": use ${ROLES.map(r => r.id).join(', ')}, or leave "kind" out for a role of your own`)
    for (const k of kinds) (duties[k] ??= []).push(name)
    const expertise = cut(oneLine(m.expertise ?? '').replace(/—/g, '-'), 120)
    jobs.push({ kinds, expertise, name, grade: m.grade, role: oneLine(need(m.role, 'role')), tasks: oneLine(need(m.tasks, 'tasks')), files: files.join(', ') || 'none', replaces: m.replaces ? oneLine(m.replaces) : '', criteria: (m.criteria ?? []).map(String), blockedBy: (m.blocked_by ?? []).map(Number) })
    // Reasoning level, for the models that take one.
    const effort = hasLevels(agent) ? (LEVELS.includes(m.effort) ? m.effort : 'medium') : ''
    // A member keeps their character from one mission to the next.
    let trait = ''
    if (lively) {
      const wish = oneLine(m.personality ?? '') || traitOf(name) || ''
      const person = wish ? known_(wish) : draw(spare) ?? lively.cast[0]
      trait = person ? person.label : cut(wish.replace(/—/g, '-'), 160)
      characters[name] = trait
      sheets[name] = person ? `${person.label}. ${person.voice}` : cut(wish, 600)
    }
    return `- **${name}** (${agent}) — ${m.grade} — ${oneLine(need(m.role, 'role'))}${expertise ? ` (expert in ${expertise})` : ''}: ${oneLine(need(m.tasks, 'tasks'))}${effort ? ` — reasoning: ${effort}` : ''}${trait ? ` — personality: ${trait}` : ''} — files: ${files.join(', ') || 'none'}${m.replaces ? ` — replaces ${oneLine(m.replaces)}` : ''}`
  })
  const squad = /^### Team: (.+)$/m.exec(previous)?.[1] ?? draw([...SQUADS])
  const lessons = recentLessons()
  const held = ROLES.filter(r => duties[r.id])
  const roleNotes = held.length ? `### Roles\n\n${held.map(r => `${roleSheet(r)} Held by: ${duties[r.id].join(', ')}.`).join('\n\n')}\n\n` : ''
  const charter = `### Team: ${squad}\n\n### Goal\n${goal}\n\n### Done when\n${done_when}\n\n### Members\n${rows.join('\n')}\n\n${roleNotes}${lessons ? `### Lessons from earlier work\n${lessons}\n\n` : ''}${lively ? `### Characters\n\n${Object.entries(sheets).map(([name, sheet]) => `**${name}**: ${sheet}`).join('\n\n')}\n\n` : ''}${PROTOCOL}${lively ? `\n${styleRules(lively)}` : ''}`
  // A new mission: nobody is finished yet.
  if (thread) for (const m of roster) unmark(thread, m.slice(m.indexOf('=') + 1), 'done')
  let result, board
  if (thread) {
    const n = write({ thread, type: 'info', message: charter, as: 'orchestrator' }, true)
    board = seedBoard(thread, title || thread, goal, done_when, jobs)
    result = `updated thread ${thread}: new mission ${n.replace('posted ', 'is ')}. Members read from that entry (forum_read after = its number - 1).`
  } else {
    result = open({ title, type: 'info', message: charter }, write)
    board = seedBoard(/opened thread (\S+)/.exec(result)[1], title, goal, done_when, jobs, from_thread)
  }
  const order = queues(roster.map(r => ({ agent: r.slice(0, r.indexOf('=')), name: r.slice(r.indexOf('=') + 1) })))
    .map(q => `\none at a time: ${q.agent} answers ${q.limit} request(s) at once. Of ${q.names.join(', ')}, launch only ${q.limit} now (whoever produces what the others need first); forum_supervise will tell you when to launch the next.`)
  const opened = thread || /opened thread (\S+)/.exec(result)[1]
  for (const r of roster) { const name = r.slice(r.indexOf('=') + 1); startUsage(opened, name, rows.find(row => row.startsWith(`- **${name}** (`))?.match(/ — reasoning: (\w+)/)?.[1]) }
  return `${result}\nteam: ${squad}\nnames: ${roster.join(', ')}\ntickets (put each member's own in its task prompt): ${board.join(', ')}${lively ? `\npersonalities: ${JSON.stringify(characters)}` : ''}${order.join('')}`
}

// Objections already shown to the orchestrator, per thread and mission. Each
// wake-up costs an orchestrator call, hence the cap.
const seen = new Map()
const MAX_WAKES = 6
const FOLLOW_EVERY = 4

// Orchestrator only. One blocking call, so watching a team costs no tokens.
async function supervise({ thread }) {
  if (AGENT !== 'orchestrator') throw new Error('reserved to the orchestrator')
  const file = fileOf(thread)
  const maxMs = (Number(process.env.FORUM_SUPERVISE_S) || 540) * 1000
  const end = Date.now() + maxMs
  const mission = Number(HEADER.exec(charters(readFileSync(file, 'utf8')).at(-1) ?? '')?.[1]) || 0
  for (; ; await pause(1000)) {
    const text = readFileSync(file, 'utf8')
    const current = entries(text).filter(e => e.n > mission)
    if (current.some(e => e.type === 'resolved')) return 'OVER: the mission is closed. Do not post; report to the human.'
    const blocked = current.some(e => e.type === 'blocked')
    const debate = openDebate(text)
    const key = `${thread}:${mission}`
    const watch = seen.get(key) ?? { n: mission, wakes: 0 }
    // Wake it on a disagreement at once, otherwise every few new messages.
    const fresh = current.filter(e => e.n > watch.n && e.author !== 'orchestrator')
    const objection = fresh.some(e => e.type === 'objection')
    const closed = current.some(e => e.type === 'resolved')
    const help = fresh.some(e => e.type === 'question' && e.to === 'orchestrator')
    if (!help && !blocked && !closed && finished(thread, text)) {
      return 'ALL DONE: every member delivered its report. Read them, check the done criterion, then close with type "resolved" (or relaunch who must fix something).'
    }
    // Queued members: once those launched are finished or asleep, the model is free for the next one.
    for (const q of help || blocked || closed ? [] : queues(membersOf(charters(text).at(-1)))) {
      const idle = n => age(stateFile(thread, n, 'done')) < Infinity || age(stateFile(thread, n, 'waiting')) < (WAIT_MAX_S + 30) * 1000
      const started = q.names.filter(n => idle(n) || current.some(e => e.author.startsWith(`${n} (`)))
      const held = q.names.filter(n => !started.includes(n))
      const told = `${key}:next:${held.join()}`
      if (held.length && started.length && started.every(idle) && !seen.has(told)) {
        seen.set(told, true)
        return `NEXT: ${q.agent} is free. Launch the next member you have not launched yet (${held.join(', ')}), saying what is already delivered. Then call forum_supervise again.`
      }
    }
    // A member waiting for the orchestrator's answer is not a stalled team.
    if (!help && !blocked && !closed && !watch.stalled && stalled(thread, text)) {
      seen.set(key, { ...watch, stalled: true })
      return 'STALLED: every member is waiting or finished and the mission is not closed. Read the thread, then post one "decision" with "to" naming who must act, and call forum_supervise again.'
    }
    if (!blocked && !closed && debate < DEBATE_LIMIT && (help || (watch.wakes < MAX_WAKES && (objection || fresh.length >= FOLLOW_EVERY || fresh.some(e => e.author === 'human'))))) {
      seen.set(key, { ...watch, n: current.at(-1).n, wakes: watch.wakes + 1 })
      const news = text.split(/^(?=## \[\d+\] )/m).slice(1).filter(p => Number(HEADER.exec(p)?.[1]) > watch.n).join('')
      if (help) return `QUESTION: a member asks you, and waits. Answer on the thread with type "answer" and "to" set to its name. Then call forum_supervise again.\n\n${news}`
      return `${objection ? 'DIVERGENCE' : 'FOLLOW'}: new messages below. Step in only if useful: "blame" (wrong or off track) or "praise" (right), with "to", or a "decision". Otherwise post nothing. Then call forum_supervise again.\n\n${news}`
    }
    if (blocked || debate >= DEBATE_LIMIT) {
      const recent = text.split(/^(?=## \[\d+\] )/m).slice(-Math.min(debate || 3, DEBATE_LIMIT)).join('')
      return blocked ? `BLOCKED: bring the question to the human.\n\n${recent}`
        : `ARBITRATE: ${debate} messages without a decision. Post ONE short "decision" now (pick an option, do not discuss), then call forum_supervise again.\n\n${recent}`
    }
    if (Date.now() >= end) return 'QUIET: nothing to arbitrate so far. If members are still working, call forum_supervise again: they may ask you a question.'
  }
}

const str = description => ({ type: 'string', description })
const schema = (properties, required = []) => ({ type: 'object', properties, required })
const kind = { type: 'string', enum: TYPES, description: 'Entry type. Use "blocked" when only the human can unblock you.' }
const TOOLS = {
  forum_supervise: ['Orchestrator: after launching a team, wait (free of tokens) until there are new messages to follow, members disagree, its debate needs arbitration, it is blocked, or it closes.',
    schema({ thread: str('team thread id') }, ['thread']), supervise],
  forum_wait: ['Sleep (free of tokens, up to 9 min) until a message concerns you, then return the new entries.',
    schema({ thread: str('thread id'), after: { type: 'integer', description: 'last entry number you have read' }, timeout_seconds: { type: 'integer' }, as: str('your member name, in a team') }, ['thread', 'after']), wait],
  forum_team: ['Create the thread of a team of 2 to 8 members that YOU lead (do not list yourself; the same agent may be listed several times, one entry per job) (charter, grades, tasks, file ownership, protocol) BEFORE delegating to them.',
    schema({ from_thread: str('ONLY to start a NEW team that continues earlier work (e.g. after a conversation was resumed): the old team thread; its spec and tickets are referenced by the new spec'), thread: str('ONLY to give a new mission to an existing team: its thread id (keeps team and member names)'), title: str('short title'), single_provider_reason: str('only if a team of 3+ must use one provider: why'), no_free_model_reason: str('only if a team of 3+ has no free model: why none can do any part'), goal: str('self-contained goal'), done_when: str('checkable completion criterion'),
      members: { type: 'array', items: schema({ agent: str('agent id from the Workers list'), grade: { type: 'string', enum: GRADES }, role: str('the role of this member, a few words, in the language of the human'), kind: { type: 'array', items: { type: 'string', enum: ROLES.map(r => r.id) }, description: 'the usual role(s) it holds, from the list in your instructions; leave out for a role of your own' }, expertise: str('what this member must know, e.g. "hydrology, R"'), personality: str('only in a team style: a character id of the cast listed in your instructions, or your own description of how this member speaks'), tasks: str('what this member does'), effort: { type: 'string', enum: LEVELS, description: 'reasoning level, matching the delegation tool used' }, replaces: str('name of the member this one replaces after a failure'), files: { type: 'array', items: { type: 'string' } }, criteria: { type: 'array', items: { type: 'string' }, description: 'acceptance criteria of this ticket, each checkable' }, blocked_by: { type: 'array', items: { type: 'integer' }, description: 'positions (1 = first member of this list) of the members who must deliver first' } }, ['agent', 'grade', 'role', 'tasks']) } },
      ['title', 'goal', 'done_when', 'members']), team],
  forum_react: ['Orchestrator: react to what happens in a team thread with ONE emoji and a short line (90 characters), shown to the human as a small bubble. Wakes nobody, costs the team nothing. Sparingly (4 per mission): a question you wonder about (🤔 ❓), a warning (⚠️ 🚧), a milestone (🎉 ✅ 🙌), noticing something (👀 🔥 🧐 😅 👍).',
    schema({ thread: str('team thread id'), emoji: { type: 'string', enum: REACTIONS }, text: str('one short line, 90 characters max; name members without @') }, ['thread', 'emoji', 'text']), react],
  forum_list: ['List discussion threads with their state (open, BLOCKED, closed).', schema({}), list],
  forum_read: ['Read a thread (only entries after number "after" if given).', schema({ thread: str('thread id'), after: { type: 'integer' } }, ['thread']), read],
  forum_open: ['Open a new thread to ask other agents a question or to think a problem through.',
    schema({ title: str('short title'), message: str('short and plain, max 600 characters'), type: kind, to: str('addressee agent, optional') }, ['title', 'message']), open],
  forum_post: ['Append an entry to an existing thread.',
    schema({ thread: str('thread id'), type: kind, message: str('a few short sentences, max 600 characters'), to: str('addressee: required to wake a sleeping teammate'), done: { type: 'boolean', description: 'true on your final report: you will not act again' }, lesson: str('orchestrator only, when closing: one thing to do or avoid next time, given to the next teams of the project'), as: str('in a team, required: your member name, or "orchestrator" if you lead it') }, ['thread', 'type', 'message']), args => `${post(args)}${overspend(args.thread, args.as)}`],
}

// Hive mode has its own tools; the team tools are for the other forum mode.
const HIVE = hiveTools({ dir: DIR, agent: AGENT, locked, roles: ROLES })
const hiveMode = () => {
  try { return JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'config', 'providers.json'), 'utf8')).orchestrator?.mode === 'hive' } catch { return false }
}
// The human posts with forum_post in every mode (from the extension).
const offered = () => hiveMode() && AGENT !== 'human' ? { ...HIVE, forum_list: TOOLS.forum_list, forum_read: TOOLS.forum_read } : TOOLS

const send = msg => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...msg })}\n`)
createInterface({ input: process.stdin }).on('line', async line => {
  let req
  try { req = JSON.parse(line) } catch { return send({ id: null, error: { code: -32700, message: 'parse error' } }) }
  const { id, method, params = {} } = req ?? {}
  if (id === undefined || id === null) return // notification
  if (method === 'initialize') {
    send({ id, result: { protocolVersion: params.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'forum', version: '0.1.0' } } })
  } else if (method === 'ping') {
    send({ id, result: {} })
  } else if (method === 'tools/list') {
    send({ id, result: { tools: process.env.FORUM_OFF ? [] : Object.entries(offered()).map(([name, [description, inputSchema]]) => ({ name, description, inputSchema })) } })
  } else if (method === 'tools/call') {
    try {
      const tools = offered()
      if (!Object.hasOwn(tools, params.name)) throw new Error(`unknown tool: ${params.name}`)
      send({ id, result: { content: [{ type: 'text', text: await tools[params.name][2](params.arguments ?? {}) }] } })
    } catch (e) {
      send({ id, result: { content: [{ type: 'text', text: `error: ${e.message}` }], isError: true } })
    }
  } else {
    send({ id, error: { code: -32601, message: `method not found: ${method}` } })
  }
})
