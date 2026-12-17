// One conversation with the orchestrator: each message is a headless dsh turn
// resuming the same session. No vscode dependency, so it is testable alone.
const { spawn } = require('child_process')
const fs = require('fs')
const os = require('os')
const path = require('path')
const solo = require('./solo')

const ACTIVITIES = [
  [/forum_team$/, 'Creating the team'], [/^(agent_|subagent)/, 'Launching the agents'], [/forum_supervise$/, 'Waiting for the team'],
  [/hive_create$/, 'Building the hive'], [/hive_watch$/, 'Watching the hive'],
  [/forum_(post|react)$/, 'Writing to the team'], [/forum_/, 'Reading the forum'], [/^skill$/, 'Reading a skill'],
  [/^(read|grep|glob|list)/, 'Reading the project'], [/^(bash|shell)/, 'Running a command'], [/^(write|edit)/, 'Editing files'],
]
const activity = tool => ACTIVITIES.find(([pattern]) => pattern.test(tool))?.[1] ?? 'Working'

// Files the user attaches are copied into the scratch folder of the project's memory, so that every agent can open them by path.
const ATTACHED = 'scratch/attachments'
const MAX_ATTACHMENT = 20 * 1024 * 1024
// files: [{ name, data (base64) }] or [{ path }]. Returns the paths agents are given: relative to the project when the memory
// is in it, absolute when it is outside.
function saveAttachments(cwd, files, store) {
  if (!store) throw new Error('no location for the memory of this project has been authorised')
  const dir = path.join(storeDir(cwd, store), ATTACHED)
  fs.mkdirSync(dir, { recursive: true })
  return files.map(file => {
    const name = path.basename(String(file.path ?? file.name ?? '')).replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^[.-]+/, '').slice(-80) || 'file'
    const data = file.path ? null : Buffer.from(String(file.data ?? ''), 'base64')
    if (file.path && !fs.statSync(file.path).isFile()) throw new Error(`${name} is not a file`)
    if ((data ? data.length : fs.statSync(file.path).size) > MAX_ATTACHMENT) throw new Error(`${name} is larger than 20 MB`)
    let target = path.join(dir, name)
    for (let n = 2; fs.existsSync(target); n++) target = path.join(dir, `${path.parse(name).name}-${n}${path.extname(name)}`)
    if (data) fs.writeFileSync(target, data)
    else fs.copyFileSync(file.path, target)
    return store.mode === 'project' ? `.myrmind/${ATTACHED}/${path.basename(target)}` : target
  })
}

// Each conversation has its wiki, written by the agents (dsh/wiki.md), inside the memory the user authorised for the project:
// <project>/.myrmind (mode 'project') or a folder outside it (mode 'external'). Never committed with the project by default.
// `store` is that memory: { dir, mode }. The name given to the agents is relative to the project in the first case.
const wikiName = id => `wiki/${String(id).replace(/[^a-z0-9-]/gi, '')}`
const wikiDir = (id, store) => store?.mode === 'project' ? `.myrmind/${wikiName(id)}` : store ? path.join(store.dir, wikiName(id)) : ''
const scratchOf = (cwd, store) => store ? path.join(storeDir(cwd, store), 'scratch') : ''
const storeDir = (cwd, store) => store?.mode === 'project' ? path.join(cwd, '.myrmind') : store ? store.dir : ''
const PAGE = /^[\p{L}\p{N}_-][\p{L}\p{N}_.-]*\.md$/u

function wikiPages(cwd, id, store) {
  if (!store) return []
  const dir = path.join(storeDir(cwd, store), wikiName(id))
  let names
  try { names = fs.readdirSync(dir).filter(n => PAGE.test(n)) } catch { return [] }
  return names.flatMap(name => {
    const text = wikiPage(cwd, id, name, store)
    if (text === null) return []
    return [{ name, title: /^#\s+(.+)$/m.exec(text)?.[1].trim() ?? name.slice(0, -3), mtime: fs.statSync(path.join(dir, name)).mtimeMs }]
  }).sort((a, b) => (b.name === 'index.md') - (a.name === 'index.md') || (a.name === 'log.md') - (b.name === 'log.md') || a.title.localeCompare(b.title))
}

// A page of the folder only: a link written by an agent must not open anything else.
function wikiPage(cwd, id, name, store) {
  if (!store) return null
  if (typeof name !== 'string' || !PAGE.test(name)) return null
  try {
    const dir = fs.realpathSync(path.join(storeDir(cwd, store), wikiName(id)))
    const file = fs.realpathSync(path.join(dir, name))
    if (path.dirname(file) !== dir || fs.statSync(file).size > 200000) return null
    return fs.readFileSync(file, 'utf8')
  } catch { return null }
}

// Added to the message. plugins/dsh-llm-claude-cli reads this block to show the images to the orchestrator.
const attachmentNote = files => files.length ? `\n\n<attachments>\n${files.join('\n')}\n</attachments>\nFiles attached by the user, saved in the project. Images are shown to you directly when your model can see them; open the others with your tools (Office files are zip archives: extract their text with a command). The agents you launch see none of this: give them these paths.` : ''

class Session {
  constructor(root, cwd, state, onChange) {
    this.root = root
    this.cwd = cwd
    this.onChange = onChange
    this.state = state ?? { sessionId: null, messages: [], requests: [], tokens: { in: 0, out: 0 } }
    // Names what belongs to this conversation alone: its wiki and its action log.
    this.state.id ??= `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
    for (const r of this.state.requests) for (const a of r.agents) if (a.status === 'running' || a.status === 'requested') a.status = 'interrupted'
    this.child = null
  }

  // After a conversation is resumed from the history its teams are gone, but their specs and tickets remain on disk:
  // tell the orchestrator once, so that it can start a new team that continues them.
  resumeNote() {
    if (!this.state.resumed) return ''
    const known = new Map()
    for (const r of this.state.requests) for (const id of r.threads ?? []) {
      if (this.scratch && fs.existsSync(path.join(this.scratch, id, 'spec.md'))) known.set(id, r.squad ?? known.get(id))
    }
    if (!known.size) return ''
    return `[Conversation resumed from the history. The earlier teams no longer exist: their members are gone. Their specs and tickets remain in ${this.scratch}/: ${[...known].map(([id, squad]) => `${id}${squad ? ` (team ${squad})` : ''}`).join(', ')}. To continue that work, read the tickets still open, then create a NEW team with forum_team and from_thread=<that thread>.]\n\n`
  }

  get busy() { return this.child !== null }

  /** @param {{dir: string, mode: string}} store the memory the user authorised: nothing is written without it */
  send(text, writable = [], files = [], store = null) {
    if (this.busy || (!text.trim() && !files.length)) return
    if (!store) throw new Error('no location for the memory of this project has been authorised')
    this.store = store
    this.scratch = scratchOf(this.cwd, store)
    const config = require(path.join(this.root, 'lib', 'config.js'))
    const folderOfWiki = wikiDir(this.state.id, store)
    fs.mkdirSync(path.join(storeDir(this.cwd, store), wikiName(this.state.id)), { recursive: true })
    fs.writeFileSync(path.join(storeDir(this.cwd, store), 'current'), folderOfWiki)
    let wiki = ''
    try { wiki = fs.readFileSync(path.join(this.root, 'dsh', 'wiki.md'), 'utf8').replaceAll('{dir}', folderOfWiki) } catch {}
    const loaded = config.generate(wiki)
    this.loaded = loaded
    const names = files.map(f => path.basename(f))
    const request = { title: (text.trim() || names.join(', ')).slice(0, 120), at: Date.now(), mode: loaded.orchestrator?.mode ?? 'hive', agents: [], threads: [] }
    this.state.requests.push(request)
    const before = this.state.messages.length
    this.state.messages.push({ who: 'user', text, ...(files.length && { files: names }) })
    const input = this.resumeNote() + text + attachmentNote(files)
    // Claude agents of a team cannot run a command at this level: nobody can run the tests.
    if (request.mode === 'squad' && config.permissionsOf(loaded) === 'project' && !this.state.warnedRun) {
      this.state.warnedRun = true
      this.state.messages.push({ who: 'notice', text: '⚠️ Team in “Project only”: the Claude agents edit files but cannot run commands, so nobody can run the tests. Choose “Approve for me” for a team that builds and checks.' })
    }
    this.state.resumed = false
    const chosen = loaded.agents?.find(a => a.id === loaded.orchestrator?.agent)
    if (request.mode !== 'agent' || !['claude', 'codex'].includes(chosen?.type)) return this.runDsh(request, input, before, writable)
    // Solo with a subscription: Claude Code or Codex itself.
    const lean = loaded.orchestrator.lean ? fs.readFileSync(path.join(this.root, 'dsh', 'lean.md'), 'utf8') : ''
    solo.start(this, request, {
      runtime: chosen.type, model: chosen.model, effort: loaded.orchestrator.effort,
      images: files.filter(f => /\.(png|jpe?g|gif|webp)$/i.test(f)).map(f => path.join(this.cwd, f)), configDir: chosen.configDir, writable, text: input, before, activity, // A native client has no wiki tool and may not write outside the project: with an external memory it is not asked to.
      append: [lean, store.mode === 'project' ? wiki : ''].filter(Boolean).join('\n\n'),
      permission: config.PERMISSIONS[config.permissionsOf(loaded)][chosen.type],
      onLimit: message => {
        this.child = null
        this.input = null
        this.state.messages.push({ who: 'notice', text: `⚠️ ${chosen.model}: quota used up (${message.slice(0, 200)}). Another account is asked to answer.` })
        this.runDsh(request, input, before, writable)
      },
    })
  }

  // A turn of the dsh engine: every mode but Solo with a subscription.
  runDsh(request, input, before, writable) {
    const config = require(path.join(this.root, 'lib', 'config.js'))
    const loaded = this.loaded
    // What another engine answered since the last turn here.
    if (this.state.native) input = solo.history(this.state.messages.slice(0, before), this.state.sessionId ? this.state.dshUpTo ?? 0 : 0) + input
    // The sandbox of the orchestrator and of the API agents (dsh/orchestrator.patch.yml).
    const sandbox = config.PERMISSIONS[config.permissionsOf(loaded)].sandbox
    const events = path.join(os.tmpdir(), `harness-events-${process.pid}-${Date.now()}.jsonl`)
    fs.writeFileSync(events, '', { mode: 0o600 })
    // Comments written while the turn runs (one JSON string per line), read by plugins/dsh-steer.
    const steer = `${events}.steer`
    fs.writeFileSync(steer, '', { mode: 0o600 })
    this.steerFile = steer
    const patch = name => ['--patch', path.join(this.root, 'dsh', name)]
    const args = ['--profile', 'agents-cli', ...patch('agents.patch.yml'), ...patch('orchestrator.patch.yml'), ...patch('orchestrator.model.yml'),
      '--json', ...(this.state.sessionId ? ['--session-id', this.state.sessionId] : []), '-']
    const profile = path.join(process.env.DSH_HOME || path.join(os.homedir(), '.dsh'), 'profiles', 'agents-cli')
    // detached: own process group, so that stop() also ends the workers (Windows kills the tree instead).
    // dsh is started through node: node_modules/.bin holds .cmd files on Windows.
    const child = spawn('node', [require(path.join(this.root, 'lib', 'dsh.js')).bin(), ...args], {
      cwd: this.cwd, detached: process.platform !== 'win32', windowsHide: true,
      env: { ...process.env, HARNESS_ROOT: this.root, MYRMIND_STORE: storeDir(this.cwd, this.store), DSH_PROFILE_DIR: profile, HARNESS_EVENTS: events, HARNESS_STEER: steer, HARNESS_LOCAL_KEY: 'local', HARNESS_WRITABLE: writable.join(path.delimiter), DSH_PERMISSION_MODE: sandbox },
    })
    this.child = child
    let buffer = ''
    let errors = ''
    let read = 0
    const pollAgents = () => {
      const lines = fs.readFileSync(events, 'utf8').split('\n').filter(Boolean)
      for (; read < lines.length; read++) this.agentEvent(request, JSON.parse(lines[read]))
    }
    const timer = setInterval(() => { try { this.collect(request); pollAgents(); this.onChange() } catch {} }, 1000)
    child.stdout.setEncoding('utf8').on('data', data => {
      const lines = (buffer + data).split('\n')
      buffer = lines.pop()
      for (const line of lines) {
        try { this.dshEvent(request, JSON.parse(line)) } catch {}
      }
      this.onChange()
    })
    child.stderr.setEncoding('utf8').on('data', d => { errors = (errors + d).slice(-2000) })
    const finish = code => {
      if (this.child !== child) return
      clearInterval(timer)
      try { this.collect(request); pollAgents(); this.collect(request) } catch {}
      try { this.journal(request, loaded) } catch {}
      fs.rmSync(events, { force: true })
      fs.rmSync(steer, { force: true })
      this.steerFile = null
      for (const a of request.agents) if (a.status === 'running' || a.status === 'requested') a.status = 'interrupted'
      if (code !== 0) this.state.messages.push({ who: 'error', text: child.stopped ? 'Stopped.' : `dsh failed (${code}). ${errors.trim()}` })
      this.child = null
      this.state.dshUpTo = this.state.messages.length
      this.onChange()
    }
    child.on('error', e => { errors = e.message; finish(-1) })
    child.on('close', finish)
    child.stdin.on('error', () => {})
    child.stdin.end(input)
    this.onChange()
  }

  // One line per model call, written as it happens: what was done and what it cost (weighted as in forum/usage.mjs).
  logAction(request, agent, model, e) {
    try {
      const line = { at: new Date(e.at ?? Date.now()).toISOString(), conv: this.state.id, mode: request.mode, agent, model: model ?? undefined,
        action: e.tools.map(t => `${t.name} ${t.what}`.trim()).join(' ; ') || 'answer', cost: Math.round(e.in - (e.cached ?? 0) * 0.9 + e.out * 5),
        in: e.in - (e.cached ?? 0), cached: e.cached, out: e.out, result: Math.round(e.tools.reduce((n, t) => n + (t.chars ?? 0), 0) / 4) }
      if (!this.scratch) return
      fs.mkdirSync(this.scratch, { recursive: true })
      fs.appendFileSync(path.join(this.scratch, 'actions.jsonl'), `${JSON.stringify(line)}\n`)
    } catch {}
  }

  // What the message just handled consumed, one line per agent, kept in the project: the counters are lost otherwise.
  // "in" leaves out cache reads, given in "cached".
  journal(request, config) {
    const mode = config.orchestrator?.mode ?? 'hive'
    const model = id => config.models?.find(m => m.id === id)?.model
    const at = new Date(request.at).toISOString()
    const seconds = (from, to) => from && to ? Math.round((to - from) / 1000) : null
    const hives = [...new Set(request.opened ?? [])].flatMap(id => {
      try { return JSON.parse(fs.readFileSync(path.join(this.scratch, id, 'hive.json'), 'utf8')).tasks } catch { return [] }
    })
    const lines = []
    if (request.tokens) lines.push({ at, mode, agent: 'orchestrator', model: model(config.orchestrator?.agent), task: request.title, calls: request.tokens.calls, in: request.tokens.in - (request.tokens.cached ?? 0), cached: request.tokens.cached ?? 0, out: request.tokens.out, seconds: seconds(request.at, Date.now()) })
    for (const a of request.agents) {
      const used = Object.values(a.usage ?? {})
      if (!used.length) continue
      const sum = key => used.reduce((n, u) => n + (u[key] || 0), 0)
      const done = hives.filter(t => a.name && t.author === a.name).map(t => `${t.id}: ${t.title}`)
      lines.push({ at, mode, agent: a.name ?? a.id, model: model(a.id), effort: a.effort, task: done.join('; ') || a.duty || a.task, status: a.status,
        calls: sum('calls'), in: sum('in') - sum('cached'), cached: sum('cached'), out: sum('out'), seconds: seconds(a.started, a.ended),
        context: used.map(u => u.diag).filter(d => d?.first).map(d => ({ first: d.first, peak: d.peak, calls: d.calls, outputs: d.outputs }))[0],
        warnings: this.state.messages.filter(m => m.who === 'agent' && (request.threads ?? []).includes(m.thread) && a.name && m.to === a.name && /^⚠️ .* tokens (\(weighted\) on|pondérés sur) /.test(m.text)).length })
    }
    if (!lines.length) return
    if (!this.scratch) return
    fs.mkdirSync(this.scratch, { recursive: true })
    fs.appendFileSync(path.join(this.scratch, 'usage.jsonl'), lines.map(l => `${JSON.stringify(l)}\n`).join(''))
  }

  // What the agents say on the forum, added to the same conversation, in the order it happens.
  collect(request) {
    const read = this.state.read ??= {}
    for (const id of new Set([request.squadThread, ...(request.opened ?? [])])) {
      if (!/^[a-z0-9-]+$/.test(id ?? '')) continue
      let text
      try { text = fs.readFileSync(path.join(storeDir(this.cwd, this.store), 'forum', `${id}.md`), 'utf8') } catch { continue }
      for (const part of text.split(/^(?=## \[\d+\] )/m).slice(1)) {
        const head = /^## \[(\d+)\] ([A-Z]+) — (.+?) — (.+)\n/.exec(part)
        if (!head || Number(head[1]) <= (read[id] ?? 0)) continue
        read[id] = Number(head[1])
        const [author, to] = head[3].split(' → ')
        // The human's own words are already in the conversation.
        if (author !== 'human') this.state.messages.push({ who: 'agent', thread: id, type: head[2], author, to, time: head[4].slice(-5), text: part.slice(head[0].length).trim() })
      }
    }
  }

  // A comment for the running turn: picked up before the orchestrator's next step.
  steer(text, files = []) {
    if (!this.busy || !(this.input || this.steerFile) || (!text.trim() && !files.length)) return false
    const comment = text.trim() + attachmentNote(files)
    if (this.input) this.input(comment)
    else fs.appendFileSync(this.steerFile, `${JSON.stringify(comment)}\n`)
    this.state.messages.push({ who: 'user', text, ...(files.length && { files: files.map(f => path.basename(f)) }) })
    this.onChange()
    return true
  }

  // The reasoning level of an agent (medium unless chosen), if its model takes one (config/efforts.json).
  effortOf(id, level) {
    try {
      const found = JSON.parse(fs.readFileSync(path.join(this.root, 'config', 'efforts.json'), 'utf8'))[id]
      return found?.levels.length ? level ?? 'medium' : level
    } catch { return level }
  }

  // An agent stopped for lack of quota: the human is told, the orchestrator has been asked to hand the task over.
  exhausted(request, e) {
    this.state.messages.push({ who: 'notice', text: `⚠️ ${e.agent}: quota used up (${e.message}). ${e.next ? `Its task is being handed to ${e.next}.` : 'No other provider can take its task over.'}` })
  }

  dshEvent(request, e) {
    // What the orchestrator is doing right now, shown while the human waits.
    if (e.type === 'tool_call') request.activity = activity(e.tool)
    if (e.type === 'tool_result' || e.type === 'text') delete request.activity
    if (e.type === 'session') this.state.sessionId = e.sessionId
    if (e.type === 'tool_call') (this.pending ??= []).push({ name: e.tool.replace(/^mcp__\w+?__/, ''), what: String(e.input?.command ?? e.input?.file_path ?? e.input?.pattern ?? e.input?.path ?? e.input?.description ?? '').slice(0, 160) })
    if (e.type === 'tool_call' && !/^(mcp__forum__|agent_)/.test(e.tool)) {
      const main = e.input?.command ?? e.input?.file_path ?? e.input?.pattern ?? e.input?.path ?? e.input?.name ?? JSON.stringify(e.input ?? {})
      this.step('orchestrator', e.callId, { name: e.tool, title: String(e.input?.description ?? '').slice(0, 120), input: String(main).slice(0, 600) })
    }
    if (e.type === 'tool_result') this.stepEnd(e.callId, String(typeof e.result === 'string' ? e.result : JSON.stringify(e.result ?? '')).slice(0, 1200), e.status !== 'completed')
    if (e.type === 'text' && e.text.trim()) this.collect(request) // what the agents said before comes first
    if (e.type === 'text' && e.text.trim()) this.state.messages.push({ who: 'orchestrator', text: e.text })
    if (e.type === 'status' && e.usage) {
      this.state.tokens.in += e.usage.inputTokens || 0
      this.state.tokens.out += e.usage.outputTokens || 0
      request.tokens ??= { in: 0, out: 0 }
      request.tokens.in += e.usage.inputTokens || 0
      request.tokens.out += e.usage.outputTokens || 0
      request.tokens.cached = (request.tokens.cached ?? 0) + (e.usage.cacheReadTokens || 0)
      request.tokens.calls = (request.tokens.calls ?? 0) + 1
      this.logAction(request, 'orchestrator', null, { at: Date.now(), in: e.usage.inputTokens || 0, cached: e.usage.cacheReadTokens || 0, out: e.usage.outputTokens || 0, tools: this.pending ?? [] })
      this.pending = []
    }
    if (e.type === 'tool_call') {
      if (e.tool === 'mcp__forum__forum_team') {
        request.team = (e.input.members || []).map(m => ({ agent: m.agent, grade: m.grade, role: [m.role, m.expertise].filter(Boolean).join(' — '), duty: m.tasks, effort: this.effortOf(m.agent, m.effort) }))
      }
      if (e.tool.startsWith('agent_')) {
        // agent_<model> or agent_<model>__<reasoning level>
        const [tool, level] = e.tool.slice(6).split('__')
        const id = tool.replace(/_/g, '-')
        // Copies of an agent are told apart by the "You are <name> (<id>)" of their task.
        const name = new RegExp(`You are ([^()\\n"\\\\]{1,40}) \\(${id}\\)`).exec(JSON.stringify(e.input))?.[1].trim()
        const member = request.team?.find(m => m.agent === id && m.name === name) ?? request.team?.find(m => m.agent === id)
        request.agents.push({ id, name, effort: this.effortOf(id, level), grade: member?.grade, role: member?.role, duty: member?.duty, callId: e.callId, task: e.input.description || '', status: 'requested' })
      }
      if (e.tool.startsWith('mcp__forum__') && e.input.thread && !request.threads.includes(e.input.thread)) request.threads.push(e.input.thread)
    }
    if (e.type === 'tool_result') {
      const agent = request.agents.find(a => a.callId === e.callId)
      if (agent && e.status !== 'completed') agent.status = 'refused'
      const opened = /^opened thread (\S+)/m.exec(String(e.result))
      if (opened) { request.threads.push(opened[1]); (request.opened ??= []).push(opened[1]) }
      const updated = /^updated thread ([a-z0-9-]+)/.exec(String(e.result))
      if (updated) request.threads.push(updated[1])
      const squad = /\nteam: (.+)/.exec(String(e.result))
      if (squad) Object.assign(request, { squad: squad[1].trim(), squadThread: (opened || updated)?.[1] })
      const names = /\nnames: (.+)/.exec(String(e.result))
      if (names) {
        // "agent=Name" pairs, in the order of the members.
        const pairs = names[1].trim().split(', ').map(p => p.split('='))
        pairs.forEach(([, name], i) => { if (request.team?.[i]) request.team[i].name = name })
      }
    }
  }

  // A command or a file access, shown in the conversation. Only the latest are kept: the conversation is saved.
  step(who, id, step) {
    this.state.messages.push({ who: 'tool', id, author: who, ...step })
    const steps = this.state.messages.filter(m => m.who === 'tool')
    if (steps.length > 150) this.state.messages.splice(this.state.messages.indexOf(steps[0]), 1)
  }

  stepEnd(id, output, error) {
    const found = this.state.messages.findLast(m => m.who === 'tool' && m.id === id)
    if (found) Object.assign(found, { output, error, done: true })
  }

  agentEvent(request, e) {
    if (e.event === 'exhausted') return this.exhausted(request, e)
    if (e.event === 'tool') {
      const agent = request.agents.find(a => (e.runId ? a.runId === e.runId : a.id === e.agent && (!e.instance || a.name === e.instance)))
      this.step(e.instance ?? agent?.name ?? e.agent ?? agent?.id ?? 'agent', `${e.key}:${e.id}`, { name: e.name, title: e.title, input: e.input })
    } else if (e.event === 'action') {
      this.logAction(request, e.instance ?? e.agent, e.agent, e)
    } else if (e.event === 'tool_end') {
      this.stepEnd(`${e.key}:${e.id}`, e.output, e.error)
    } else if (e.event === 'usage') {
      // Running totals, one per process or local run: replaced, never added twice.
      let mine = request.agents.filter(a => (e.runId ? a.runId === e.runId : a.id === e.agent))
      if (e.instance && mine.some(a => a.name === e.instance)) mine = mine.filter(a => a.name === e.instance)
      const agent = mine.find(a => a.usage?.[e.key]) ?? mine.findLast(a => a.status === 'running') ?? mine.at(-1)
      if (agent) (agent.usage ??= {})[e.key] = { in: e.in, cached: e.cached, out: e.out, calls: e.calls, diag: e.diag }
    } else if (e.event === 'start') {
      // spawn-backed (local) agents report "spawn": match them with any pending one.
      const agent = request.agents.find(a => !a.runId && a.status === 'requested' && (a.id === e.provider || e.provider === 'spawn'))
      if (agent) Object.assign(agent, { runId: e.runId, status: 'running', started: e.at })
    } else {
      const agent = request.agents.find(a => a.runId === e.runId)
      if (agent) Object.assign(agent, { status: e.stopReason === 'completed' ? 'done' : e.stopReason, ended: e.at })
    }
  }

  stop() {
    if (!this.child) return
    this.child.stopped = true
    if (process.platform === 'win32') return void spawn('taskkill', ['/pid', String(this.child.pid), '/T', '/F'], { windowsHide: true })
    try { process.kill(-this.child.pid, 'SIGTERM') } catch {}
  }
}

// The usage log of a project summed by mode and by model. "cached" comes on top of "in" (see journal).
let read = {}
function projectUsage(scratch) {
  const file = path.join(scratch, 'usage.jsonl')
  let mtime
  try { mtime = fs.statSync(file).mtimeMs } catch { return { modes: [], models: [] } }
  if (read.file === file && read.mtime === mtime) return read.sums
  const modes = new Map(), models = new Map()
  for (const e of usageLines(scratch, Infinity)) {
    // Weighted as in forum/usage.mjs.
    const tokens = Math.round((e.in || 0) + (e.cached || 0) * 0.1 + (e.out || 0) * 5)
    const mode = modes.get(e.mode) ?? { mode: e.mode, at: new Set(), tokens: 0 }
    mode.at.add(e.at)
    mode.tokens += tokens
    modes.set(e.mode, mode)
    const name = e.model ?? e.agent
    const model = models.get(name) ?? { model: name, runs: 0, tokens: 0, warnings: 0 }
    model.runs++
    model.tokens += tokens
    model.warnings += e.warnings || 0
    models.set(name, model)
  }
  read = { file, mtime, sums: { modes: [...modes.values()].map(({ at, ...m }) => ({ ...m, messages: at.size })), models: [...models.values()] } }
  return read.sums
}

// The latest lines of the usage log, newest first.
function usageLines(scratch, count = 200, name = 'usage.jsonl', conv) {
  // count: Infinity for the whole log. conv: only the lines of that conversation.
  try {
    return fs.readFileSync(path.join(scratch, name), 'utf8').split('\n').flatMap(line => { try { return [JSON.parse(line)] } catch { return [] } }).filter(l => !conv || l.conv === conv).slice(-count).reverse()
  } catch { return [] }
}

// The whole log as a tab-separated table, to paste in a spreadsheet or a message.
const COLUMNS = ['at', 'mode', 'agent', 'model', 'cost', 'in', 'cached', 'out', 'result', 'action']
function usageTable(scratch, conv) {
  const lines = usageLines(scratch, Infinity, 'actions.jsonl', conv).reverse()
  return { count: lines.length, text: [COLUMNS, ...lines.map(l => COLUMNS.map(c => String(l[c] ?? '').replace(/\s+/g, ' ')))].map(row => row.join('\t')).join('\n') }
}

// What happened in a hive, from its state (forum/hive.mjs): its tasks and who checked them, and its traces by type.
function hiveActivity(scratch, ids) {
  return Object.fromEntries(ids.flatMap(id => {
    let hive
    try { hive = JSON.parse(fs.readFileSync(path.join(scratch, id, 'hive.json'), 'utf8')) } catch { return [] }
    const traces = {}
    for (const t of hive.traces) traces[t.type] = (traces[t.type] ?? 0) + 1
    // Checks are not work of their own: they show as the checker of what they checked.
    const tasks = hive.tasks.filter(t => t.kind !== 'verify').map(t => ({ id: t.id, title: t.title, level: t.level, status: t.status, author: t.author ?? t.owner,
      checker: hive.traces.findLast(x => x.type === 'verified' && x.task === t.id)?.by, rejected: t.failures.length }))
    return [[id, { tasks, traces }]]
  }))
}

module.exports = { scratchOf, storeDir, Session, wikiDir, wikiPages, wikiPage, projectUsage, usageLines, usageTable, hiveActivity, saveAttachments, ATTACHED }
