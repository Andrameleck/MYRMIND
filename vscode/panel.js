// The view of MYRMIND: the sidebar and the tab are the same page, served by one set of handlers. The engine runs in its own
// process (app/cli.mjs); this file asks, shows and forwards. It speaks to the page in the form the page has always had
// (a conversation, requests, agents, threads), made from what the engine knows: the page does not know the engine.
// Nothing here holds a key: they go to the engine's key store.
const vscode = require('vscode')
const crypto = require('crypto')
const fs = require('fs')
const path = require('path')
const { findNode, accessesOf, call, setting } = require('./engine')
const { suspensionText, resumeAction, resumable, createResumer, terminalLabel, singleFlight } = require('./suspension')
const { standing, standingText, FINISH, RAISE, LEAVE } = require('./standing')
const { wikiexport } = { wikiexport: () => require('./wikiexport.js') }

const TYPES = { INFORM: 'INFO', ASK: 'QUESTION', REQUEST: 'TASK', WARN: 'BLOCKED', PROPOSE: 'PROPOSAL', CHALLENGE: 'OBJECTION', REFUTE: 'OBJECTION', CONCLUDE: 'DECISION' }
const LEVELS = { plan: 0, confirm: 1, autonomous: 2 }
const LEVEL_TEXTS = require('./permission-levels.json')
const LIVE = ['running', 'unknown']

function create(context, { engine, memory }) {
  const views = new Set()
  const log = vscode.window.createOutputChannel ? vscode.window.createOutputChannel('MYRMIND') : { appendLine() {}, dispose() {} }
  let running = null
  let runningMission = null
  let picked = null
  let selected = null // the conversation on screen: its id
  let quotas = null
  let loadingQuotas = false
  let wiki = []
  let wikiDir = null
  let lastStatus = {}
  const roots = () => (vscode.workspace.workspaceFolders ?? []).map(f => f.uri.fsPath)
  const folder = () => {
    const all = roots()
    if (picked && all.includes(picked)) return picked
    const active = vscode.window.activeTextEditor && vscode.workspace.getWorkspaceFolder(vscode.window.activeTextEditor.document.uri)?.uri.fsPath
    return active ?? all[0]
  }
  // Where a resumption stands, told with every state: 'preparing' (accepted, nothing runs yet), 'starting' (the engine runs, no agent has started), 'running' (an agent has started).
  let phase = null
  const post = message => { const told = message.type === 'state' ? { ...message, phase } : message; for (const v of views) v.postMessage(told) }
  const node = () => findNode(setting(vscode, 'node'))
  const ask = request => call(node(), engine(), { workspace: folder(), ...request }).done
  const storage = (action, args) => memory.action(folder(), action, args)
  const consent = () => memory.ensure(folder())
  // Technical details go to the log; what the person needs to act on goes to a native notification, never into the conversation.
  const fail = error => { const text = String(error?.message ?? error); if (process.env.MYRMIND_DEBUG) console.error(error?.stack); log.appendLine(text); vscode.window.showErrorMessage(`MYRMIND: ${text}`); if (/conversation history can not be read/.test(text)) historyDecision() }
  const sure = (text, ...buttons) => vscode.window.showWarningMessage(text, { modal: true }, ...buttons)

  // ---- what the page is shown ----
  const clean = text => String(text ?? '').split('\n\nDiscussed in this conversation:')[0].split('\n\nEarlier in this conversation:')[0].split('\n\nAttached by the user.')[0].trim()
  const modelName = (m, agent) => Object.keys(m.usage?.[agent] ?? {})[0] ?? m.agents.find(a => a.id === agent)?.model ?? null

  /** The plan of a team or a hive, as a table and the one question the person is asked (the page turns the block into a dialog). */
  const planText = a => {
    const rows = a.agents.map(x => `| ${x.id} | ${x.post ?? ''} | ${x.model ?? 'chosen when it works'} |`)
    const ask = [{ question: `Launch this ${a.mode === 'hive' ? 'hive' : 'team'}?`, options: ['Launch this team (recommended)', 'One agent only', 'Cancel'] }]
    return `The plan: ${a.tasks.length} task(s)${a.agents.length ? `, ${a.agents.length} agent(s)` : ''}${a.maxModelCalls ? `, up to ${a.maxModelCalls} model calls` : ''}.\n\n${a.tasks.map(t => `- **${t.id}** — ${t.title}`).join('\n')}\n\n${rows.length ? `| Agent | Post | Model |\n|---|---|---|\n${rows.join('\n')}\n\n` : ''}\`\`\`ask\n${JSON.stringify(ask)}\n\`\`\``
  }

  /** A conversation as the page shows it: what was said, what the agents did, and the requests with their consumption. */
  function sessionOf(c, missions, { complete = false } = {}) {   // `complete`: every mission of the conversation was read; without it no action is offered
    const messages = []
    const requests = []
    const pending = []
    // What was only discussed, at its place among the missions.
    const talk = [...(c?.chats ?? [])]
    const talked = upTo => { while (talk.length && talk[0].after <= upTo) { const x = talk.shift(); messages.push({ who: 'user', text: x.ask }, { who: 'orchestrator', text: x.reply }) } }
    for (const [index, m] of missions.entries()) {
      talked(index)
      messages.push({ who: 'user', text: clean(m.objective) })
      const name = id => { const model = modelName(m, id); const role = m.agents.find(a => a.id === id)?.role; return ['orch', 'orchestrator', 'chat'].includes(id) || ['chat', 'orchestrator'].includes(role) ? 'orchestrator' : model ? `${id} (${model})` : id }
      for (const t of m.tasks) {
        if (!t.report && !t.artifacts.length && t.state !== 'running') continue
        messages.push({ who: 'tool', id: `${m.mission}-${t.id}`, author: name(t.producer ?? 'orchestrator'), name: 'task', title: t.id, input: t.title, output: String(t.report ?? '').slice(0, 800),
          done: ['review', 'parked', 'done', 'accepted'].includes(t.state), error: ['failed', 'cancelled'].includes(t.state) })
      }
      for (const x of m.messages) messages.push({ who: 'agent', type: TYPES[x.intent] ?? 'INFO', author: name(x.from), to: x.to === 'user' ? 'you' : name(x.to), text: x.content, time: '', thread: x.thread, mission: m.mission })
      const lines = m.tasks.map(t => `- **${t.id}** — ${t.state}${t.blocked ? `: ${t.blocked}` : t.report ? `: ${String(t.report).split('\n')[0].slice(0, 300)}` : ''}`)
      if (m.approval?.state === 'waiting' && !m.status) messages.push({ who: 'orchestrator', text: planText(m.approval) })
      // A mission that did not get through says what was done, what is missing and asks what to do next.
      const card = m.mission === runningMission ? null : standing(m)
      if (card) messages.push({ who: 'orchestrator', text: `${m.status ? `**${terminalLabel(m.status)}**\n\n` : ''}${standingText(card)}` })
      else if (m.status || m.tasks.some(t => t.report || t.blocked)) messages.push({ who: 'orchestrator', text: `${m.status ? `**${terminalLabel(m.status)}**\n\n` : ''}${lines.join('\n')}` })
      // Left open by the engine for inactivity: not finished, not running, resumable. Shown for every such mission; the action is offered for the latest one only, and never during a run.
      if (m.suspended && !m.status && m.mission !== runningMission) messages.push({ who: 'orchestrator', suspendedMission: m.mission, text: suspensionText(m.suspended), ...(complete && !running && !resumer.busy() && resumable(missions, { running: false }) === m.mission ? { action: resumeAction(c?.id, m.mission) } : {}) })
      if (!m.status) for (const t of m.tasks) {
        if (['review', 'parked'].includes(t.state)) pending.push({ mission: m.mission, task: t.id, kind: 'review', title: t.title, text: t.report ?? '' })
        else if (t.state === 'waiting' && t.question) pending.push({ mission: m.mission, task: t.id, kind: 'question', title: t.title, text: t.question })
        else if (t.state === 'waiting' && t.notice) pending.push({ mission: m.mission, task: t.id, kind: 'notice', title: t.title, text: t.notice })
      }
      const lead = Object.values(m.usage?.orch ?? m.usage?.chat ?? {}).reduce((t, u) => ({ in: t.in + u.in, cached: t.cached + u.cached, written: t.written + (u.written ?? 0), out: t.out + u.out, calls: t.calls + u.calls }), { in: 0, cached: 0, written: 0, out: 0, calls: 0 })
      const agents = m.agents.filter(a => !['orch', 'chat'].includes(a.id) && !['orchestrator', 'chat'].includes(a.role)).map(a => {
        const u = m.usage?.[a.id] ?? {}
        const spans = Object.values(u)
        return { id: Object.keys(u)[0] ?? a.model ?? a.id, name: a.id, role: a.position ?? a.role, duty: a.holds?.join(', ') || '', status: a.doing ? 'running' : a.calls ? 'done' : 'planned',
          usage: Object.fromEntries(Object.entries(u).map(([k, v]) => [k, { in: v.in, cached: v.cached, written: v.written ?? 0, out: v.out, calls: v.calls }])),
          started: spans.length ? Math.min(...spans.map(s => s.started ?? Infinity)) : undefined, ended: spans.length && !a.doing ? Math.max(...spans.map(s => s.ended ?? 0)) : undefined }
      })
      requests.push({ at: Date.now(), title: clean(m.objective), mode: m.mode, squad: m.mode === 'squad' ? 'Team' : undefined, squadThread: m.mode === 'squad' ? `team-${m.mission}` : undefined, mission: m.mission,
        tokens: lead.calls ? lead : null, agents, activity: m.agents.map(a => a.doing).filter(Boolean)[0] ?? '', opened: [] })
    }
    talked(Infinity)
    return { id: c?.id ?? 'none', messages, requests, pending }
  }

  /** The discussions between agents, in the form the page has always read. */
  function threadsOf(missions) {
    const out = []
    for (const m of missions) {
      const by = new Map()
      for (const x of m.messages) by.set(x.thread, [...(by.get(x.thread) ?? []), x])
      for (const [id, list] of by) {
        const body = list.map((x, i) => `## [${i + 1}] ${TYPES[x.intent] ?? 'INFO'} — ${x.from}${x.to ? ` → ${x.to}` : ''} — 2000-01-01 00:00\n${x.content}`).join('\n\n')
        out.push({ id: `${m.mission}:${id}`, text: `# ${id}\n\n${body}\n`, board: '', waiting: [], waitsFor: {} })
      }
    }
    return out
  }

  /** The tasks of a hive, as the page has always shown them. */
  const hivesOf = missions => Object.fromEntries(missions.filter(m => m.mode === 'hive').map(m => [m.mission, {
    tasks: m.tasks.map(t => ({ id: t.id, title: t.title, level: 'medium', author: t.producer, checker: null, rejected: Math.max(0, (t.revision ?? 1) - 1), status: ['review', 'parked', 'done', 'accepted'].includes(t.state) ? 'done' : t.state })),
    traces: { delivered: m.tasks.filter(t => t.report).length, verified: m.tasks.filter(t => ['done', 'accepted'].includes(t.state)).length, rejected: m.tasks.reduce((n, t) => n + Math.max(0, (t.revision ?? 1) - 1), 0),
      evaporated: 0, discovery: m.claims.filter(c => c.kind === 'fact').length, deadend: 0, ask: m.messages.filter(x => x.intent === 'ASK').length, decision: m.organisation?.decisions?.length ?? 0 } }]))

  const efforts = agents => Object.fromEntries(agents.map(a => [a.id, { levels: a.type === 'openai' ? (a.reasoning === 'yes' ? ['low', 'medium', 'high'] : []) : ['low', 'medium', 'high'] }]))

  // What changes rarely is not asked of the engine again for every action (each ask is a process of its own): the presets never change in a session; the skills and the storage state only by an action of the person, which clears them (and after `ttl` for what changes from outside).
  const kept = new Map()
  const keep = (key, ttl, fetch) => {
    const hit = kept.get(key)
    if (hit && Date.now() - hit.at < ttl) return hit.value
    const value = fetch().then(v => { if (v === undefined) kept.delete(key); return v }, e => { kept.delete(key); throw e })
    kept.set(key, { at: Date.now(), value })
    return value
  }
  const forget = (...keys) => { for (const k of keys.length ? keys : [...kept.keys()]) kept.delete(k) }
  /** The profile of the conversation on screen, else the configured one, else the narrower of the usual two. */
  let onScreen = null
  const profileShown = cfg => (onScreen && onScreen.id === selected && onScreen.profile) || cfg?.profile?.profile || 'confirm'
  /** Asks the person before a change or a command; closing the window is a refusal. */
  async function askPermission(event) {
    const what = event.kind === 'write' ? `change ${event.files.join(', ')}` : `run: ${event.command}`
    const say = await vscode.window.showWarningMessage(`MYRMIND asks to ${what}`, { modal: true, detail: `Because ${event.why}.` }, 'Allow')
    await ask({ op: 'permit', mission: event.mission, id: event.id, allow: say === 'Allow' }).catch(fail)
  }
  /** The page state with only what the configuration decides rebuilt from `cfg` (the engine's answer to config.get, or that answer with a configuration about to be saved); the rest is the last state. */
  function lightFrom(cfg) {
    const c = cfg.config
    const agents = (c.models ?? []).map(m => { const p = (c.providers ?? []).find(x => x.id === m.provider) ?? {}; return { id: m.id, model: m.model, provider: m.provider, type: p.type, cost: m.cost, api: p.api, reasoning: p.reasoning, disabled: m.disabled === true || m.worker === false } })
    lastStatus = { ...lastStatus, version: context.extension.packageJSON.version, busy: !!running || resumer.busy(), wiki, quotas, loadingQuotas, profile: profileShown(cfg), derived: cfg.profile?.derived !== false, clients: cfg.clients, savedKeys: cfg.keys ?? [], skillCount: cfg.skills ?? null, skipped: cfg.skipped ?? [], policy: c.orchestrator?.policy ?? '',
      config: { ...c, agents, orchestrator: { agent: '', effort: 'low', mode: 'agent', ...c.orchestrator } }, efforts: efforts(agents) }
    return lastStatus
  }
  /** `light`: only the configuration changed (an option): the rest of the page state, already known, is kept and only what the configuration decides is rebuilt. */
  async function snapshot({ light = false } = {}) {
    const dir = folder()
    const version = context.extension.packageJSON.version
    // Node.js is the user's: it is looked for, never installed. Without it the engine can not start.
    try { node() } catch (e) { return { type: 'state', version, folder: dir ?? null, busy: false, session: null, history: [], config: null, problem: `${e.message} Install it from https://nodejs.org, then reopen this view.` } }
    const lighter = light && !running && lastStatus?.config && dir === lastStatus.folder
    let known = null
    if (!lighter) try { known = dir ? await keep(`where:${dir}`, 60000, () => memory.where(dir)) : null } catch (e) { log.appendLine(String(e.message ?? e)) }
    // the engine calls that do not depend on one another are started together (each one is a process of its own)
    const cfgP = ask({ op: 'config.get' }).catch(e => { log.appendLine(String(e.message ?? e)); return null })
    const storageP = dir && !lighter ? keep(`storage:${dir}`, 60000, () => storage('status')).catch(() => null) : Promise.resolve(null)
    const listP = dir && known && !lighter ? ask({ op: 'conversations.list', summary: true }).catch(() => []) : null
    const asked = selected   // the conversation on screen is read together with the list, not after it
    const shownP = listP && asked ? ask({ op: 'conversations.shown', id: asked }).catch(() => null) : null
    const cfg = await cfgP
    if (lighter && cfg) return lightFrom(cfg)
    const out = { type: 'state', version, folder: dir ?? null, folders: roots(), busy: !!running || resumer.busy(), config: null, session: null, history: [], wiki, quotas, loadingQuotas, threads: [], hives: {}, pending: [],
      profile: profileShown(cfg), derived: cfg?.profile?.derived !== false, levels: LEVEL_TEXTS, clients: cfg?.clients, savedKeys: cfg?.keys ?? [], skillCount: cfg?.skills ?? null, skipped: cfg?.skipped ?? [], policy: cfg?.config?.orchestrator?.policy ?? '' }
    if (cfg) {
      const c = cfg.config
      const agents = (c.models ?? []).map(m => { const p = (c.providers ?? []).find(x => x.id === m.provider) ?? {}; return { id: m.id, model: m.model, provider: m.provider, type: p.type, cost: m.cost, api: p.api, reasoning: p.reasoning, disabled: m.disabled === true || m.worker === false } })
      out.config = { ...c, agents, orchestrator: { agent: '', effort: 'low', mode: 'agent', ...c.orchestrator } }
      out.efforts = efforts(agents)
      const [presets, mine] = await Promise.all([keep('presets', Infinity, () => ask({ op: 'presets' })).catch(() => []), keep('skills', 30000, () => ask({ op: 'skills.list' })).catch(() => null)])
      out.presets = presets
      out.skills = mine?.mine ?? []
    }
    out.storage = await storageP
    if (dir && known) {
      const list = await listP
      const current = list.find(c => c.id === selected)
      const shown = current?.legacy ? null : current
      onScreen = shown ? { id: shown.id, profile: shown.profile ?? null } : null
      if (onScreen?.profile) out.profile = onScreen.profile
      const together = shown && shown.id === asked ? (await shownP)?.missions : null
      const missions = together ?? (shown?.missions?.length ? (await Promise.all(shown.missions.map(m => ask({ op: 'show', mission: m }).catch(() => null)))).filter(Boolean) : [])
      out.session = current?.legacy ? { id: current.id, messages: current.legacy.messages.map(m => ({ who: m.who === 'user' ? 'user' : 'orchestrator', text: m.text })), requests: [], pending: [] } : sessionOf(shown, missions, { complete: missions.length === (shown?.missions?.length ?? 0) })
      out.pending = running ? [] : out.session.pending
      out.threads = threadsOf(missions)
      out.hives = hivesOf(missions)
      out.history = list.filter(c => c.id !== selected).map(c => ({ id: c.id, at: c.at, title: c.title, missions: c.legacy ? c.legacy.missions : c.missions.length, tokens: c.legacy ? c.legacy.tokens : c.tokens ?? 0,
        squads: (c.modes ?? []).map(m => ({ agent: 'Solo', subagents: 'Delegation', squad: 'Team', hive: 'Hive' })[m]).filter(Boolean) }))
      out.missionIds = missions.map(m => m.mission)
      out.log = missions.flatMap(m => m.activations.map(a => ({ at: a.at, agent: a.agent, action: `${a.action}${a.task ? ` ${a.task}` : ''}`, cost: a.charged ?? 0, in: a.input ?? 0, cached: a.cached ?? 0, written: a.written ?? 0, out: a.output ?? 0, result: 0 })))
    }
    lastStatus = out      // also without a project: what the configuration decides is then still known to the light refresh
    return out
  }
  const refresh = async () => { try { post(await snapshot()) } catch (e) { fail(e) } }

  // ---- a mission ----
  /** A history that can not be read stays as it is, and nothing is written to it, until the person decides (issue #39). */
  async function historyDecision() {
    try {
      const [file] = await ask({ op: 'conversations.damaged' })
      if (!file) return
      log.appendLine(`conversation history unreadable, left in place: ${file}`)
      const answer = await vscode.window.showWarningMessage(`MYRMIND: the conversation history can not be read and is left as it is: ${file}. Missions wait until it is repaired, or until you start a new history (this file is then kept beside it).`, 'Start a new history')
      if (answer !== 'Start a new history') return
      const { kept } = await ask({ op: 'conversations.reset' })
      log.appendLine(`new history; the unreadable one is kept: ${kept}`)
      await refresh()
    } catch (e) { log.appendLine(`history: ${e.message}`) }
  }

  /** The first time the view opens in a project: what the original extension kept is taken over, never moved or deleted. */
  async function migrate() {
    const notes = []
    try {
      const sources = [path.join(context.globalStorageUri.fsPath, 'engine', 'config', 'providers.json'), path.join(engine(), 'config', 'providers.json')]
      const r = await ask({ op: 'config.migrate', sources })
      if (r.migrated) { notes.push(`Settings taken over from ${r.from}. ${r.notes.join(' ')}`); vscode.window.showInformationMessage('MYRMIND: your settings from the earlier version were taken over; nothing was removed from it.') }
    } catch (e) { log.appendLine(`migration: ${e.message}`) }
    const history = context.workspaceState.get('history', [])
    if (folder() && history.length && !context.workspaceState.get('historyTaken')) {
      try {
        if (await memory.where(folder())) {
          const r = await ask({ op: 'conversations.import', history })
          await context.workspaceState.update('historyTaken', true)
          if (r.added) notes.push(`${r.added} earlier conversation(s) added to the history (read only).`)
        }
      } catch (e) { log.appendLine(`history: ${e.message}`) }
    }
    if (folder()) historyDecision()   // not awaited: the view does not wait for the answer
    for (const n of notes) log.appendLine(n)
  }

  const single = singleFlight(runMission)
  // Once the run is over (and only then: one at a time), what was kept meanwhile is sent.
  const run = async request => {
    await single(request)
    const next = held.shift()
    if (next) await handlers.send(next)
  }
  run.busy = single.busy
  // Typed while no mission can take a comment yet (its first call is still being made, or it is only a discussion):
  // kept, then sent as the next message. Nothing typed is ever dropped.
  let held = []
  const holdBack = m => { held.push(m); vscode.window.showInformationMessage('MYRMIND: your message will be sent when this one is done.') }

  async function runMission(request) {
    if (running) throw new Error('A mission is already running.')
    if (!vscode.workspace.isTrusted) throw new Error('Trust this workspace first: a mission writes files in your project.')
    const [, cfg] = await Promise.all([consent(), ask({ op: 'config.get' })])   // neither depends on the other; nothing runs before both
    const o = cfg.config.orchestrator ?? {}
    const overrides = accessesOf(setting(vscode, 'accesses'))
    // The model chosen in the picker comes first for the routing; "automatic" leaves the choice to the router. A manual choice
    // is a preference, not a fence: if its quota is used up another declared access may take over, unless the policy is "fixed".
    const preferred = o.agent && (overrides.length ? overrides : cfg.accesses).find(a => a.id === o.agent)
    const policy = o.routing ?? (preferred ? 'first' : undefined)
    const routing = policy === 'fixed' && preferred ? { policy, fixed: preferred.id } : policy ? { policy } : undefined
    const given = { budget: setting(vscode, 'budget'), sessions: setting(vscode, 'sessions'), cognition: setting(vscode, 'cognition'), approval: setting(vscode, 'approval'), delegation: setting(vscode, 'delegation') }
    const body = { op: 'run', canAsk: true, chat: true, workspace: folder(), mode: o.mode ?? 'agent', ...(overrides.length ? { accesses: overrides } : {}), ...(preferred ? { preferred: preferred.id } : {}), ...(routing ? { routing } : {}),
      ...Object.fromEntries(Object.entries(given).filter(([, v]) => v && (typeof v !== 'object' || Object.keys(v).length))), ...request }
    running = call(node(), engine(), body, event => {
      if (event.type === 'started') { selected = event.conversation; runningMission = event.mission; refresh() }
      if (event.type === 'permission') askPermission(event)
      if (event.type === 'fallback') vscode.window.showWarningMessage(`MYRMIND: ${event.from} reached its limit; another access you declared takes over.`)
      if (event.type === 'warning') { log.appendLine(event.text); vscode.window.showWarningMessage(`MYRMIND: ${event.text}`) }
      // The first agent has started: the page is told at once, without reading anything (a read here would compete with the engine just before its first request).
      if (event.type === 'journal' && event.event === 'activation.started' && phase?.step === 'starting') { phase = { ...phase, step: 'running' }; post({ type: 'state', ...lastStatus, busy: true }) }
      if (event.type === 'journal' || event.type === 'files' || event.type === 'tests') { clearTimeout(run.timer); run.timer = setTimeout(refresh, 800) }
    })
    // A resumed mission says nothing when it starts: it is known from the request, so that it is no longer presented as suspended.
    if (request.mission) { runningMission = request.mission; phase = { mission: request.mission, step: 'starting' } }
    // What was asked is on screen at once: the engine first has to decide whether it is work, which takes a model call.
    const shown = lastStatus.session
    post({ type: 'state', ...lastStatus, busy: true, ...(request.objective ? { session: { id: shown?.id ?? 'none', requests: [], pending: [], ...shown, messages: [...shown?.messages ?? [], { who: 'user', text: clean(request.objective) }] } } : {}) })
    try {
      const result = await running.done
      if (result.halted && result.halted !== 'paused') vscode.window.showWarningMessage(`MYRMIND: ${result.halted}`)
    } finally { running = null; runningMission = null; phase = null; await refresh() }
  }

  /** The missions of a conversation as the engine shows them now (the page's copy may be old). */
  async function missionsOf(conversation) {
    const got = await ask({ op: 'conversations.shown', id: conversation }).catch(() => null)
    if (!got || !Array.isArray(got.ids) || got.missions.length !== got.ids.length) return null
    return got.missions.every((m, i) => m.mission === got.ids[i]) ? got.missions : null     // one failed or mismatched read: the whole list is unusable
  }
  const resumer = createResumer({ read: missionsOf, selected: () => selected, busy: () => !!running || run.busy(), launch: r => run(r) })

  /** The last mission of the conversation on screen, if any. */
  async function lastMission() {
    const conv = await ask({ op: 'conversations.get', id: selected }).catch(() => null)
    const last = conv?.missions?.at(-1)
    return last ? await ask({ op: 'show', mission: last }).catch(() => null) : null
  }

  /** The answer to the choice offered for a mission that did not get through: true when it was one, and has been acted on. */
  async function chose(m, text) {
    const card = standing(m)
    if (!card) return false
    const say = String(text).split('→').pop().trim()
    // Only the reply of the dialog, or the words of a choice, answers it: anything else typed is a new request.
    const answered = String(text).includes(`${card.ask.question} →`)
    if (say === RAISE) { await vscode.commands.executeCommand('workbench.action.openSettings', 'myrmind.budget'); return true }
    if (say === LEAVE) { if (!m.status) await ask({ op: 'decide', mission: m.mission, decision: { action: 'stop' } }); await refresh(); return true }
    if (say === FINISH) {
      if (!m.status) await ask({ op: 'decide', mission: m.mission, decision: { action: 'stop' } })
      await run({ objective: card.followUp, conversation: selected }).catch(fail)
      return true
    }
    if (card.question && answered && say !== 'no preference') {
      await ask({ op: 'decide', mission: m.mission, decision: { action: 'answer', task: card.question.task, note: say } })
      await run({ mission: m.mission, conversation: selected }).catch(fail)
      return true
    }
    return false
  }

  const attached = async files => post({ type: 'attached', files: (await ask({ op: 'attachments.save', files })).map(f => f.name) })

  /** The configuration with one part changed; a wider level of permission is never taken silently. */
  async function changeConfig(change) {
    const got = await ask({ op: 'config.get' })
    const cfg = got.config
    const next = change(structuredClone(cfg))
    const before = got.profile.profile
    const after = next.profile ?? before
    if ((LEVELS[after] ?? 0) > (LEVELS[before] ?? 0)) {
      const level = LEVEL_TEXTS.profiles.find(l => l.id === after)
      if (level.consent && await sure(`${level.consent} You can lower this at any time.`, 'Allow') !== 'Allow') { await refresh(); return false }
    }
    // The page shows the new option at once (what is about to be saved); the engine's own answer replaces it, or a failure puts the real state back.
    // Never for the permission level: a level shown is a level in force, so it is shown once it is saved.
    if (next.profile === cfg.profile && !running && lastStatus?.config) post(lightFrom({ ...got, config: next }))
    try { await ask({ op: 'config.save', config: next }) } catch (e) { fail(e); await refresh(); return false }
    post({ type: 'saved', light: true })   // an option, not the providers form: the page keeps its model catalogues
    try { post(running ? await snapshot() : await snapshot({ light: true })) } catch (e) { fail(e) }
    return true
  }

  const handlers = {
    ready: async () => { forget(); await refresh(); await migrate(); forget(); await refresh() },
    selectFolder: m => { if (roots().includes(m.folder)) { picked = m.folder; selected = null } forget(); return refresh() },
    reset: () => { selected = null; return refresh() },
    // A suspended mission: the page sends identifiers (conversation, mission), never text. A stale or concurrent request is refused, not redirected.
    resumeMission: async m => {
      const first = !resumer.busy() && !running
      const pending = resumer({ type: m.type, conversation: m.conversation, mission: m.mission })   // accepted (or refused as busy) synchronously
      if (first && resumer.busy()) phase = { mission: m.mission, step: 'preparing' }
      if (resumer.busy()) post({ type: 'state', ...lastStatus, busy: true })                     // the page hides the action during the whole preparation
      const r = await pending.catch(fail)
      if (first) phase = null
      if (r?.refused) { vscode.window.showInformationMessage(`MYRMIND: not resumed (${r.refused}).`); post({ type: 'resumeRefused' }) }
      await refresh()
    },
    send: async m => {
      if (run.busy()) return holdBack(m)
      // A plan waits for the person: the answer to its question decides; anything else replaces it.
      const last = selected ? await lastMission() : null
      const waiting = last?.approval?.state === 'waiting' && !last.status ? last : null
      if (last && !waiting && await chose(last, m.text)) return
      if (waiting) {
        // The page answers "n. question → option"; a message typed by hand is read the same way, by its last words.
        const say = String(m.text).split('→').pop().trim()
        if (/^Launch/i.test(say)) { await ask({ op: 'decide', mission: waiting.mission, decision: { action: 'approve' } }); return run({ mission: waiting.mission, conversation: selected }).catch(fail) }
        await ask({ op: 'decide', mission: waiting.mission, decision: { action: 'stop' } })
        if (/^Cancel$/i.test(say)) return refresh()
        if (/^One agent only$/i.test(say)) return run({ mode: 'agent', objective: clean(waiting.objective), conversation: selected }).catch(fail)
      }
      return run({ objective: m.text, ...(selected ? { conversation: selected } : {}), ...(m.files?.length ? { attach: m.files } : {}) }).catch(fail)
    },
    steer: async m => {
      if (runningMission) return ask({ op: 'steer', mission: runningMission, text: m.text })
      if (!running && !resumer.busy()) return handlers.send(m)   // nothing runs after all: an ordinary message
      holdBack(m)
    },
    stop: () => { held = []; running?.stop() },
    pause: () => { held = []; running?.pause() },
    orchestrator: m => changeConfig(c => { c.orchestrator = { ...c.orchestrator, agent: m.agent, effort: m.effort, mode: m.mode }; return c }),
    execution: m => changeConfig(c => { c.orchestrator = { ...c.orchestrator, ...(m.routing !== undefined ? { routing: m.routing || undefined } : {}) }; return c }),
    // The choice holds for the conversation on screen and for the next new ones. A level shown is a level in force: shown once saved.
    permissions: async m => {
      const on = onScreen && onScreen.id === selected ? onScreen.id : null
      if (on) {
        const level = LEVEL_TEXTS.profiles.find(l => l.id === m.level)
        if (!level) return
        if (LEVELS[m.level] > LEVELS[onScreen.profile ?? 'confirm'] && level.consent && await sure(`${level.consent} You can lower this at any time.`, 'Allow') !== 'Allow') return refresh()
        try { await ask({ op: 'conversations.profile', id: on, profile: m.level }) } catch (e) { fail(e); return refresh() }
        onScreen = { id: on, profile: m.level }
        const got = await ask({ op: 'config.get' })
        await ask({ op: 'config.save', config: { ...got.config, profile: m.level } }).catch(fail)
        return refresh()
      }
      await changeConfig(c => { c.profile = m.level; return c })
    },
    save: async m => { const { agents, ...rest } = m.config; await changeConfig(() => rest) },
    workers: m => changeConfig(c => { for (const x of c.models) if (m.workers[x.id] !== undefined) { if (m.workers[x.id]) delete x.worker; else x.worker = false } return c }),
    lean: m => changeConfig(c => { c.orchestrator = { ...c.orchestrator, lean: m.on || undefined }; return c }),
    savePolicy: m => changeConfig(c => { c.orchestrator = { ...c.orchestrator, policy: m.text.trim() || undefined }; return c }),
    defaultPolicy: () => changeConfig(c => { c.orchestrator = { ...c.orchestrator, policy: undefined }; return c }),
    models: async m => {
      try { const r = await ask({ op: 'models.list', address: m.address, apiKeyEnv: m.apiKeyEnv, api: m.api }); post({ type: 'models', address: m.address, ...r }) } catch (e) { post({ type: 'models', address: m.address, error: String(e.message ?? e) }) }
    },
    login: async m => {
      const cfg = (await ask({ op: 'config.get' })).config
      const p = (cfg.providers ?? []).find(x => x.id === m.id)
      if (!p || !['codex', 'claude'].includes(p.type) || !p.configDir) return
      const dir = p.configDir.replace(/^~(?=\/|$)/, require('os').homedir())
      // Claude Code's own sign-in, with all the ways it offers: it keeps the login in that folder, MYRMIND never sees it.
      const terminal = vscode.window.createTerminal({ name: `MYRMIND: sign in ${p.id}`, ...(p.type === 'claude' ? { env: { CLAUDE_CONFIG_DIR: dir } } : {}) })
      terminal.show()
      if (p.type === 'claude') return terminal.sendText('claude auth login')
      // A login of MYRMIND's own: the folder is named for the client, never the everyday one unless it is the one you gave.
      terminal.sendText(`CODEX_HOME='${dir}' codex -c cli_auth_credentials_store='"file"' login`)
    },
    quotas: async () => {
      loadingQuotas = true; await refresh()
      try { quotas = { list: await ask({ op: 'quotas' }) } } catch (e) { fail(e) }
      loadingQuotas = false; await refresh()
    },
    // History: only the entry is ever removed; the missions and what they taught the project stay.
    historyView: async m => {
      const list = (await snapshot()).history
      const c = list[m.index]
      if (!c) return
      const conv = await ask({ op: 'conversations.get', id: c.id })
      const missions = (await Promise.all((conv.missions ?? []).map(x => ask({ op: 'show', mission: x }).catch(() => null)))).filter(Boolean)
      const state = conv.legacy ? { messages: conv.legacy.messages.map(x => ({ who: x.who === 'user' ? 'user' : 'orchestrator', text: x.text })), requests: [] } : sessionOf(conv, missions)
      post({ type: 'historyView', index: m.index, state })
    },
    // the list the person is looking at is the last one sent: no second full snapshot just to find the card
    historyResume: async m => {
      try { const c = (lastStatus?.history ?? (await snapshot()).history)[m.index]; if (c) { selected = c.id; await refresh() } }
      finally { post({ type: 'opened' }) }   // whatever happened, the page stops saying it is opening
    },
    historyDelete: async m => {
      const c = (lastStatus?.history ?? (await snapshot()).history)[m.index]
      if (!c || await sure('Remove this conversation from the history? Its missions and what they taught the project stay.', 'Remove') !== 'Remove') return
      post({ type: 'historyRemoved', id: c.id })     // the card leaves the page now; the state that follows is the proof
      await ask({ op: 'conversations.forget', id: c.id }); await refresh()
    },
    attach: async () => {
      const files = await vscode.window.showOpenDialog({ canSelectMany: true, canSelectFolders: false, openLabel: 'Attach' })
      if (files?.length) await attached(files.map(u => ({ path: u.fsPath })))
    },
    attachData: m => attached(m.files),
    attachUris: m => attached(m.uris.map(u => ({ path: vscode.Uri.parse(u, true).fsPath }))),
    addSkill: async () => {
      const dir = await vscode.window.showOpenDialog({ canSelectFolders: true, canSelectFiles: false, canSelectMany: false, openLabel: 'Add this skill (a folder with SKILL.md)' })
      if (dir?.[0]) { await ask({ op: 'skills.add', folder: dir[0].fsPath }); await refresh() }
    },
    removeSkill: async m => { await ask({ op: 'skills.remove', name: m.name }); forget('skills'); await refresh() },
    profiles: async () => post({ type: 'profiles', ...(await ask({ op: 'profiles.list' })) }),
    saveProfile: async m => post({ type: 'profiles', ...(await ask({ op: 'profiles.save', role: m.role })) }),
    removeProfile: async m => post({ type: 'profiles', ...(await ask({ op: 'profiles.remove', id: m.id })) }),
    saveKey: async m => { await ask({ op: 'keys.save', name: m.name, value: m.value }); await refresh() },
    // The person's decisions on what waits for them.
    decide: async m => {
      await ask({ op: 'decide', mission: m.mission, decision: m.decision })
      if (m.decision.action === 'stop') return refresh()
      return run({ mission: m.mission, conversation: selected }).catch(fail)
    },
    resume: m => run({ mission: m.mission, conversation: selected }).catch(fail),
    // The knowledge of the project as pages: the engine exports them as Markdown.
    wikiList: async () => {
      if (!folder() || !(await memory.where(folder()))) return
      const out = await storage('export', {})
      wikiDir = out.dir
      wiki = []
      const walk = (dir, prefix) => {
        for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
          const file = path.join(dir, e.name)
          if (e.isDirectory()) walk(file, `${prefix}${e.name}/`)
          else if (e.isFile() && e.name.endsWith('.md') && wiki.length < 300) {
            const text = fs.readFileSync(file, 'utf8')
            wiki.push({ name: `${prefix}${e.name}`, title: /^#\s+(.+)$/m.exec(text)?.[1] ?? e.name.replace(/\.md$/, ''), mtime: fs.statSync(file).mtimeMs })
          }
        }
      }
      if (wikiDir) walk(wikiDir, '')
      await refresh()
    },
    wikiPage: m => {
      if (!wikiDir || !wiki.some(p => p.name === m.name)) return
      const file = path.resolve(wikiDir, m.name)
      if (!file.startsWith(path.resolve(wikiDir) + path.sep)) return
      post({ type: 'wikiPage', name: m.name, path: file, text: fs.readFileSync(file, 'utf8') })
    },
    wikiExport: async () => {
      if (!wiki.length) await handlers.wikiList()
      const pages = wiki.map(p => ({ name: p.name, text: fs.readFileSync(path.join(wikiDir, p.name), 'utf8') }))
      if (!pages.length) return void vscode.window.showInformationMessage('MYRMIND: no knowledge to export yet.')
      const exporter = wikiexport()
      const title = `MYRMIND — ${path.basename(folder())}`
      const direct = Boolean(exporter.browser())
      const type = direct ? 'pdf' : 'html'
      const target = await vscode.window.showSaveDialog({ defaultUri: vscode.Uri.file(path.join(folder(), `wiki-${new Date().toISOString().slice(0, 10)}.${type}`)), filters: { [type.toUpperCase()]: [type] }, saveLabel: 'Export' })
      if (!target) return
      if (direct && await exporter.printPdf(target.fsPath, title, pages)) return void vscode.env.openExternal(target)
      const page = target.fsPath.replace(/\.pdf$/i, '') + (direct ? '.html' : '')
      fs.writeFileSync(page, exporter.html(title, pages, true))
      await vscode.env.openExternal(vscode.Uri.file(page))
      vscode.window.showInformationMessage('MYRMIND: in the print window of your browser, choose “Save as PDF”.')
    },
    usageLog: () => post({ type: 'usageLog', lines: lastStatus.log ?? [] }),
    copyUsageLog: async () => {
      const lines = lastStatus.log ?? []
      if (lines.length) await vscode.env.clipboard.writeText(['Time\tAgent\tAction\tIn\tCached\tOut\tCharged', ...lines.map(l => [l.at, l.agent, l.action, l.in, l.cached, l.out, l.cost].join('\t'))].join('\n'))
      post({ type: 'copied', count: lines.length })
    },
    forumPost: async m => { if (runningMission) { await ask({ op: 'steer', mission: runningMission, text: m.text }); post({ type: 'forumPosted' }) } else vscode.window.showInformationMessage('MYRMIND: no mission is running; write in the conversation to follow up.') },
    openFile: m => {
      const root = folder()
      const file = path.resolve(root, String(m.path).replace(/^~(?=\/)/, require('os').homedir()))
      if (!file.startsWith(root + path.sep) && !(wikiDir && file.startsWith(path.resolve(wikiDir) + path.sep))) return
      return vscode.window.showTextDocument(vscode.Uri.file(file), m.line ? { selection: new vscode.Range(m.line - 1, 0, m.line - 1, 0) } : undefined)
    },
    // The memory of the project: where it is, who may see it, copies, and the knowledge as Markdown.
    storage: async m => {
      forget(`storage:${folder()}`, `where:${folder()}`)
      if (m.action === 'forget' && await sure('Ask again where to keep the data of this project? Nothing is deleted.', 'Ask again') !== 'Ask again') return
      if (m.action === 'restore' && await sure(`Restore ${m.args.name}? The current database is kept as a backup first.`, 'Restore') !== 'Restore') return
      if (m.action === 'move' && await sure(`Copy the data ${m.args.to === 'project' ? 'into the project (.myrmind/)' : 'outside the project'}? The original stays until you remove it.`, 'Copy') !== 'Copy') return
      if (m.action === 'relink' && await sure(`Link this project to that memory${m.args.replace ? '? What this project holds now is copied aside first, never deleted' : '?'}`, 'Link') !== 'Link') return
      if (m.action === 'authorise') { await storage('authorise', m.args); return refresh() }
      const result = await storage(m.action, m.args)
      if (m.action === 'export') vscode.window.showInformationMessage(`${result.written} knowledge file(s) written to ${result.dir}${result.skipped.length ? `; ${result.skipped.length} left out (secret-like content)` : ''}.`)
      if (m.action === 'import') vscode.window.showInformationMessage(`${result.imported} imported as candidates, ${result.known} already known, ${result.refused.length} refused.`)
      if (m.action === 'backup') vscode.window.showInformationMessage('Backup made.')
      return refresh()
    },
    importFrom: async () => {
      const dir = await vscode.window.showOpenDialog({ canSelectFolders: true, canSelectFiles: false, canSelectMany: false, openLabel: 'Import knowledge from this folder' })
      if (dir?.[0]) { const r = await storage('import', { from: dir[0].fsPath }); vscode.window.showInformationMessage(`${r.imported} imported as candidates, ${r.known} already known, ${r.refused.length} refused.`); return refresh() }
    },
  }

  function attach(webview) {
    webview.options = { enableScripts: true, localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'media')] }
    const uri = f => webview.asWebviewUri(vscode.Uri.joinPath(context.extensionUri, 'media', f))
    const nonce = crypto.randomBytes(16).toString('base64')
    webview.html = fs.readFileSync(path.join(__dirname, 'media', 'index.html'), 'utf8')
      .replace(/\{csp\}/g, webview.cspSource).replace(/\{nonce\}/g, nonce)
      .replace('{version}', context.extension.packageJSON.version).replace('{css}', uri('main.css')).replace('{js}', uri('main.js'))
    webview.onDidReceiveMessage(async m => { try { await handlers[m.type]?.(m) } catch (error) { fail(error) } })
    views.add(webview)
    return () => views.delete(webview)
  }
  return { attach, refresh, handlers, stop: () => running?.stop(), folder, dispose: () => log.dispose?.() }
}

module.exports = { create }
