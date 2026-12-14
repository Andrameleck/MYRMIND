// The launcher of the colony (docs/colony.md): no model decides here. It reads the tickets of a hive, starts one
// short-lived agent per ready ticket, and stops when all are done or when judgement is needed.
// The architect (a model, once) turns the request into tickets; the inspector (a model, once) checks the result.
// No arbiter yet.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { locked } from './lock.mjs'

const SERVER = fileURLToPath(new URL('./server.mjs', import.meta.url))
const TIER = { simple: 1, medium: 2, hard: 2, expert: 3 }
const EFFORT = { simple: 0, medium: 1, hard: 2, expert: 2 }
const EFFORTS = ['low', 'medium', 'high']
const closed = t => ['done', 'dropped'].includes(t.status)
const covers = (a, b) => a === b || b.startsWith(`${a}/`) || a.startsWith(`${b}/`)
const overlap = (x, y) => x.some(a => y.some(b => covers(a, b)))

// The nearest tier there is; for a check, another provider than the author's when there is one.
export function pick(models, ticket, author) {
  const wanted = TIER[ticket.level] ?? 2
  const others = author ? models.filter(m => m.provider !== author.provider) : []
  return [...(others.length ? others : models)].sort((a, b) => Math.abs(a.tier - wanted) - Math.abs(b.tier - wanted) || b.tier - a.tier)[0]
}

// One level of reasoning more after a rejection.
export const effortOf = ticket => EFFORTS[Math.min(2, (EFFORT[ticket.level] ?? 1) + (ticket.failures?.length ? 1 : 0))]

// What can start now: checks first, and never two builders on the same files.
export function ready(hive, running) {
  const busy = new Set(running.map(j => j.ticket.id))
  const written = [...running.filter(j => j.kind === 'build').flatMap(j => j.ticket.files), ...hive.tasks.filter(t => t.status === 'claimed').flatMap(t => t.files)]
  const disputed = t => (hive.traces ?? []).some(x => x.type === 'objection' && !x.resolved && x.task === t.id)
  const jobs = hive.tasks.filter(t => t.status === 'review' && !busy.has(t.id) && !disputed(t)).map(ticket => ({ kind: 'check', ticket }))
  for (const ticket of hive.tasks) {
    if (ticket.status !== 'open' || busy.has(ticket.id) || ticket.failures.length >= 2) continue
    if (!ticket.after.every(a => closed(hive.tasks.find(t => t.id === a)))) continue
    if (overlap(ticket.files, written)) continue
    written.push(...ticket.files)
    jobs.push({ kind: 'build', ticket })
  }
  return jobs
}

export const prompt = (job, id) => `You are ${job.name} (${job.model.id}), an agent of hive ${id}. Call hive_next(hive="${id}", as="${job.name}", model="${job.model.id}", task="${job.ticket.id}") ONCE and do what it answers. After your hive_done or hive_check, or if it answers HIVE DONE, end at once with a two-line report. Never call hive_next a second time.`

const hivesIn = cwd => {
  try { return readdirSync(join(cwd, '.scratch')).filter(d => existsSync(join(cwd, '.scratch', d, 'hive.json'))) } catch { return [] }
}
// The strongest at hand for judgement, Claude first at equal tier.
const judge = models => [...models].sort((a, b) => Math.abs(a.tier - 2) - Math.abs(b.tier - 2) || (a.provider === 'claude' ? -1 : 1))[0]

export const architectPrompt = file => `You are the architect of a colony of short-lived coding agents. Read the request in ${file} and the project files you need. Do not write any code.
If a decision that changes the work is open and only the human can take it, ask at most 5 numbered questions with your recommended answer, and create nothing.
Otherwise call hive_create once, then end with a two-line report.
Tickets: few and substantial, since every agent costs a start-up (usually 2 to 5; one is fine for small work). Each ticket writes its own files, never shared with a ticket that can run at the same time, and includes its tests. "after" lists only real dependencies. When parts must fit, the goal states the file names, function names and signatures they share, so that two tickets can run together. Level: simple, medium, hard or expert. Criteria must be checkable by running something.`

export const inspectorPrompt = file => `You are the inspector of a colony: you built nothing. The work asked for is in ${file}. Check that the project does it: run the tests, and try the parts together the way the user would, in particular that the interface loads and calls the code that exists with the right names and values. Change no file. End with one line "PASS" or "MISSING: <what, shortly>", then what you could not check.`

// Turns a request into a hive. Returns { id } or, when the architect has questions, { id: null, said }.
export async function architect({ cwd, request, models, start = starter(cwd) }) {
  mkdirSync(join(cwd, '.forum'), { recursive: true })
  mkdirSync(join(cwd, '.scratch'), { recursive: true })
  const before = new Set(hivesIn(cwd))
  let n = 1
  while (existsSync(join(cwd, '.scratch', `request-${n}.md`))) n++
  const file = `.scratch/request-${n}.md`
  writeFileSync(join(cwd, file), `${request.trim()}\n`)
  const result = await start({ role: 'architect', name: 'architect', model: judge(models), effort: 'high', prompt: architectPrompt(file) })
  const id = hivesIn(cwd).find(d => !before.has(d))
  if (!id) return { id: null, request: file, ...result }
  // Every ticket packet carries the goal: it always names the full request.
  const path = join(cwd, '.scratch', id, 'hive.json')
  locked(path, () => {
    const hive = JSON.parse(readFileSync(path, 'utf8'))
    Object.assign(hive, { request: file, goal: `The full request is in ${file}: read it before working. ${hive.goal}` })
    writeFileSync(path, JSON.stringify(hive, null, 1))
  })
  return { id, request: file, ...result }
}

export function inspect({ cwd, id, models, start = starter(cwd, id) }) {
  const { request } = JSON.parse(readFileSync(join(cwd, '.scratch', id, 'hive.json'), 'utf8'))
  return start({ role: 'inspector', name: 'inspector', model: judge(models), effort: 'high', prompt: inspectorPrompt(request ?? `.scratch/${id}/spec.md`) })
}

// models: [{ id, provider: 'claude'|'codex', model, tier: 1|2|3, configDir }]. start(job) resolves when the agent ends.
export async function run({ cwd, id, models, start = starter(cwd, id), max = 3, agents = 40, log = () => {} }) {
  if (!models.length) throw new Error('no model to launch')
  const file = join(cwd, '.scratch', id, 'hive.json')
  const read = () => JSON.parse(readFileSync(file, 'utf8'))
  const write = change => locked(file, () => { const hive = read(); change(hive); writeFileSync(file, JSON.stringify(hive, null, 1)) })
  // Rejected tickets go to a new agent, not back to their author.
  write(hive => { hive.ephemeral = false })
  const running = []
  const authors = {}
  const lost = {}
  const results = []
  let count = 0
  for (;;) {
    for (const job of ready(read(), running)) {
      if (running.length >= max || count >= agents || (lost[job.ticket.id] ?? 0) >= 2) continue
      job.model = pick(models, job.ticket, job.kind === 'check' ? authors[job.ticket.id] : undefined)
      job.effort = effortOf(job.ticket)
      job.name = `${job.model.provider}_${++count}`
      if (job.kind === 'build') authors[job.ticket.id] = job.model
      log(`${job.name}: ${job.kind} ${job.ticket.id} (${job.model.model}, ${job.effort})`)
      running.push(job)
      job.done = start(job).catch(error => ({ error: error.message })).then(result => ({ job, result }))
    }
    if (!running.length) break
    const { job, result } = await Promise.race(running.map(j => j.done))
    running.splice(running.indexOf(job), 1)
    results.push({ name: job.name, kind: job.kind, ticket: job.ticket.id, model: job.model.id, effort: job.effort, ...result })
    // Gone for good: what it held is free again, and nothing waits for it.
    write(hive => {
      const me = hive.agents[job.name]
      if (me) me.ended = true
      const t = hive.tasks.find(x => x.id === job.ticket.id)
      const stuck = job.kind === 'build' ? t.status === 'claimed' || (t.status === 'open' && !me?.built) : t.status === 'review'
      if (t.status === 'claimed' && t.owner === job.name) Object.assign(t, { status: 'open', owner: undefined })
      if (t.checker === job.name) t.checker = undefined
      if (stuck) lost[t.id] = (lost[t.id] ?? 0) + 1
    })
  }
  const left = read().tasks.filter(t => !closed(t)).map(t => ({ id: t.id, status: t.status, why: t.failures.length >= 2 ? 'rejected twice' : (lost[t.id] ?? 0) >= 2 ? 'agents ended without delivering' : count >= agents ? 'agent limit reached' : 'blocked' }))
  return { done: !left.length, left, agents: count, results }
}

// Starts a Claude or Codex agent as a process of its own, with the hive server and nothing else.
export function starter(cwd, id, { profile = process.env.DSH_PROFILE_DIR || join(homedir(), '.dsh', 'profiles', 'agents-cli'), minutes = 20 } = {}) {
  const without = re => Object.fromEntries(Object.entries(process.env).filter(([k]) => !re.test(k)))
  const home = dir => resolve(dir.replace(/^~(?=$|\/)/, homedir()))
  const modules = join(profile, 'node_modules')
  return job => {
    const claude = job.model.provider === 'claude'
    const bundled = join(modules, '@anthropic-ai', `claude-agent-sdk-${process.platform}-${process.arch}`, process.platform === 'win32' ? 'claude.exe' : 'claude')
    const command = claude ? (existsSync(bundled) ? bundled : 'claude') : process.execPath
    const text = job.prompt ?? prompt(job, id)
    // The architect plans and writes no code; the inspector runs things and changes nothing.
    const tools = { architect: 'Read,Glob,Grep,Skill', inspector: 'Read,Glob,Grep,Bash,Skill' }[job.role] ?? 'Read,Edit,Write,Bash,Glob,Grep,Skill'
    const forum = { FORUM_AGENT: job.role === 'architect' ? 'orchestrator' : job.model.provider, HARNESS_COLONY: '1' }
    const args = claude
      ? ['-p', text, '--model', job.model.model, '--strict-mcp-config', '--mcp-config', JSON.stringify({ mcpServers: { forum: { command: process.execPath, args: [SERVER], env: forum } } }),
          '--tools', tools, '--permission-mode', 'acceptEdits', '--allowedTools', 'mcp__forum', 'Bash(node:*)', '--output-format', 'json', '--no-session-persistence']
      : [join(modules, '@openai', 'codex', 'bin', 'codex.js'), 'exec', '--skip-git-repo-check', '--ephemeral', '--json', '-s', job.role === 'architect' ? 'read-only' : 'workspace-write', '-m', job.model.model,
          '-c', `model_reasoning_effort="${job.effort}"`, '-c', `mcp_servers.forum.command=${JSON.stringify(process.execPath)}`, '-c', `mcp_servers.forum.args=${JSON.stringify([SERVER])}`,
          ...Object.entries(forum).flatMap(([k, v]) => ['-c', `mcp_servers.forum.env.${k}="${v}"`]), '-c', 'mcp_servers.forum.tool_timeout_sec=600', '-c', 'mcp_servers.forum.default_tools_approval_mode="approve"', text]
    const env = claude
      ? { ...without(/^ANTHROPIC_|^CLAUDE_CODE_(OAUTH|USE_)/), CLAUDE_CONFIG_DIR: home(job.model.configDir || '~/.claude'), CLAUDE_CODE_EFFORT_LEVEL: job.effort, CCO_TEAM_MEMBER: '1' }
      : { ...without(/^OPENAI_|^CODEX_API_KEY$/), CODEX_HOME: home(job.model.configDir || '~/.codex') }
    return new Promise((done, fail) => {
      const began = Date.now()
      const child = spawn(command, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], timeout: minutes * 60e3 })
      let out = ''
      let err = ''
      child.stdout.on('data', d => { out += d })
      child.stderr.on('data', d => { err += d })
      child.on('error', fail)
      child.on('close', code => done({ code, seconds: Math.round((Date.now() - began) / 1000), ...usageOf(out, claude), ...(code ? { error: (err || out).slice(-400) } : {}) }))
    })
  }
}

// { in, cached, out } of a finished agent; empty when it was cut.
function usageOf(out, claude) {
  const events = out.split('\n').flatMap(line => { try { return [JSON.parse(line)].flat() } catch { return [] } })
  const end = events.findLast(e => e.type === (claude ? 'result' : 'turn.completed'))
  const u = end?.usage
  if (!u) return {}
  const said = String((claude ? end.result : events.findLast(e => e.item?.type === 'agent_message')?.item.text) ?? '').slice(0, 2000)
  return claude
    ? { said, in: u.input_tokens + u.cache_creation_input_tokens, cached: u.cache_read_input_tokens, out: u.output_tokens }
    : { said, in: u.input_tokens - u.cached_input_tokens, cached: u.cached_input_tokens, out: u.output_tokens }
}

// In the project folder, with the subscription models of the settings:
//   node forum/colony.mjs plan <request.md>   the architect writes the tickets; read them, then:
//   node forum/colony.mjs run <hive id>       the colony works, then the inspector checks
//   node forum/colony.mjs auto <request.md>   both, without stopping for approval
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [command, argument] = process.argv.slice(2)
  if (!['plan', 'run', 'auto'].includes(command) || !argument) {
    console.error('usage: colony.mjs plan <request.md> | run <hive id> | auto <request.md>')
    process.exit(2)
  }
  const { createRequire } = await import('node:module')
  const config = createRequire(import.meta.url)('../lib/config.js').load()
  const rank = { low: 1, medium: 2, high: 3, free: 1 }
  const models = config.agents.filter(a => a.worker !== false && !a.disabled && a.type !== 'openai')
    .map(a => ({ id: a.id, provider: a.type, model: a.model, configDir: a.configDir, tier: a.tier ?? rank[a.cost] ?? 2 }))
  const cwd = process.cwd()
  mkdirSync(join(cwd, '.forum'), { recursive: true })
  const report = { agents: [] }
  let id = argument
  if (command !== 'run') {
    const plan = await architect({ cwd, request: readFileSync(argument, 'utf8'), models })
    report.agents.push({ role: 'architect', ...plan })
    if (!plan.id) { console.log(plan.said ?? plan.error ?? 'the architect created nothing'); process.exit(3) }
    id = plan.id
    const hive = JSON.parse(readFileSync(join(cwd, '.scratch', id, 'hive.json'), 'utf8'))
    console.log(`hive ${id}\n${hive.tasks.map(t => `  ${t.id} [${t.level}]${t.after.length ? ` after ${t.after.join(', ')}` : ''}: ${t.title} — ${t.files.join(', ')}`).join('\n')}`)
    if (command === 'plan') process.exit(0)
  }
  const result = await run({ cwd, id, models, log: console.log })
  report.agents.push(...result.results.map(r => ({ role: r.kind, ...r })))
  if (result.done) report.agents.push({ role: 'inspector', ...await inspect({ cwd, id, models }) })
  Object.assign(report, { id, done: result.done, left: result.left, verdict: report.agents.find(a => a.role === 'inspector')?.said })
  writeFileSync(join(cwd, '.scratch', id, 'run.json'), JSON.stringify(report, null, 1))
  console.log(result.done ? report.verdict : `stopped: ${JSON.stringify(result.left)}`)
  process.exit(result.done ? 0 : 1)
}
