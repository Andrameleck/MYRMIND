const vscode = require('vscode')
const { execFile } = require('child_process')
const crypto = require('crypto')
const fs = require('fs')
const path = require('path')
const { Session } = require('./session')
const setup = require('./setup')
const experimental = require('./experimental')

function activate(context) {
  const views = new Set()
  let session
  let panel
  let quotas = null
  let loadingQuotas = false

  // A repository named by the user (setting, or root.txt written by scripts/install-extension.sh) wins;
  // otherwise the engine installed by the extension itself.
  const ownRoot = () => vscode.workspace.getConfiguration('curia').get('root') || context.globalState.get('root') || defaultRoot()
  const engineDir = path.join(context.globalStorageUri.fsPath, 'engine')
  const managed = () => !ownRoot() && setup.embedded()
  // Checked at each launch: the dsh the user chose may have been updated or removed since.
  const dshProblem = () => { try { return setup.ready(engineDir) ? require(path.join(engineDir, 'lib', 'dsh.js')).problem() : '' } catch { return '' } }
  const needsSetup = () => managed() && (!setup.ready(engineDir) || !!dshProblem())
  const root = () => ownRoot() || (managed() && setup.ready(engineDir) ? engineDir : '')
  const engine = () => {
    if (!root()) throw new Error('MYRMIND engine not found: open MYRMIND once to set it up')
    return root()
  }
  const memory = require('./memory').create({ engine })
  const memoryAsked = new Set()
  /** The raw discussions of the forum: private, in the memory the person authorised. */
  const forumDir = () => { const s = require('./session.js'); const where = memory.cached(folder()); return where ? path.join(s.storeDir(folder(), where), 'forum') : path.join(require('os').tmpdir(), 'myrmind-no-memory') }
  /** The scratch folder (tickets, specs, usage logs) of the memory the person authorised; a path nothing exists at before that. */
  const scratch = () => require('./session.js').scratchOf(folder() ?? '', memory.cached(folder())) || path.join(require('os').tmpdir(), 'myrmind-no-memory')
  const defaultRoot = () => { try { return fs.readFileSync(path.join(__dirname, 'root.txt'), 'utf8').trim() } catch { return '' } }
  const lib = name => {
    if (!root()) throw new Error('MYRMIND repository not found: set “curia.root” (the folder that contains scripts/dsh.sh), or run scripts/install-extension.sh again')
    return require(path.join(root(), 'lib', name))
  }
  const folder = () => vscode.workspace.workspaceFolders?.[0]?.uri.fsPath
  const post = message => { for (const v of views) v.postMessage(message) }
  const fail = error => vscode.window.showErrorMessage(`MYRMIND: ${error.message}`)

  const getSession = () => {
    if (!session && folder()) {
      session = new Session(root(), folder(), context.workspaceState.get('session'), () => {
        context.workspaceState.update('session', session.state)
        push()
      })
    }
    return session
  }

  // Past conversations: archived on "new conversation", resumable from the History tab.
  const history = () => context.workspaceState.get('history', [])
  const spentIn = st => st.requests.reduce((t, r) => t + (r.tokens ? r.tokens.in + r.tokens.out : 0) + r.agents.reduce((n, a) => n + Object.values(a.usage ?? {}).reduce((m, u) => m + u.in + u.out, 0), 0), 0)
  const archiveOf = st => ({ at: st.requests[0]?.at ?? Date.now(), title: (st.messages.find(m => m.who === 'user')?.text ?? 'Untitled').slice(0, 100),
    squads: [...new Set(st.requests.map(r => r.squad).filter(Boolean))], missions: st.requests.length, tokens: spentIn(st), state: st })
  const archiveCurrent = () => session?.state?.messages?.length ? context.workspaceState.update('history', [archiveOf(session.state), ...history()].slice(0, 40)) : Promise.resolve()

  // The tickets of a team, then its spec (<memory>/scratch/<thread>/, written by the forum server).
  function board(id) {
    const dir = path.join(scratch(), id)
    const read = file => { try { return fs.readFileSync(file, 'utf8') } catch { return '' } }
    const spec = read(path.join(dir, 'spec.md'))
    if (!spec) return ''
    let names = []
    try { names = fs.readdirSync(path.join(dir, 'issues')).filter(f => f.endsWith('.md')).sort() } catch {}
    const lines = names.map(f => {
      const text = read(path.join(dir, 'issues', f))
      const field = name => new RegExp(`^\\*\\*${name}:\\*\\* (.*)$`, 'm').exec(text)?.[1] ?? ''
      const ticked = (text.match(/^- \[x\]/gim) ?? []).length, all = (text.match(/^- \[[ x]\]/gim) ?? []).length
      const status = field('Status')
      return `- ${status === 'resolved' ? '✔' : status === 'wontfix' ? '✖' : '○'} **${/^# (.*)$/m.exec(text)?.[1] ?? f}** — ${field('Assignee')} — ${ticked}/${all} checked`
    })
    return `### Tickets\n${lines.join('\n')}\n\n${spec.replace(/^# /, '### ').replace(/^## /gm, '#### ')}`
  }

  // Who is asleep on the forum (the server leaves a file), and whom each member's open ticket waits for.
  function presence(dir, id) {
    let waiting = []
    try {
      const prefix = `${id}.waiting.`
      waiting = fs.readdirSync(path.join(dir, '.state')).filter(f => f.startsWith(prefix)).map(f => decodeURIComponent(f.slice(prefix.length)))
    } catch {}
    const issues = path.join(scratch(), id, 'issues')
    let tickets = []
    try {
      tickets = fs.readdirSync(issues).filter(f => f.endsWith('.md')).map(f => {
        const text = fs.readFileSync(path.join(issues, f), 'utf8')
        const field = name => new RegExp(`^\\*\\*${name}:\\*\\* (.*)$`, 'm').exec(text)?.[1] ?? ''
        return { number: f.split('-')[0], who: field('Assignee'), open: field('Status') === 'ready-for-agent', blockers: field('Blocked by').match(/\d+/g) ?? [] }
      })
    } catch {}
    const waitsFor = {}
    for (const t of tickets.filter(t => t.open)) waitsFor[t.who] = tickets.filter(b => b.open && t.blockers.includes(b.number)).map(b => b.who)
    return { waiting, waitsFor }
  }

  function threads() {
    const dir = forumDir()
    try {
      return fs.readdirSync(dir).filter(f => f.endsWith('.md')).sort().reverse().map(f => ({ id: f.slice(0, -3), text: fs.readFileSync(path.join(dir, f), 'utf8'), board: board(f.slice(0, -3)), ...presence(dir, f.slice(0, -3)) }))
    } catch { return [] }
  }

  let installing = null // { step, log } while the engine is being set up
  let setupError = ''
  function pushSetup() {
    if (!needsSetup()) return
    const update = setup.installed(engineDir) && !dshProblem()
    const choosing = !update && !installing && setup.supported()
    if (choosing && !found) check()
    post({ type: 'setup', update, supported: setup.supported(), installing, error: setupError || dshProblem(), found: choosing ? found : null, checking: choosing && !found })
  }

  // What the machine already has: Node.js, dsh, model providers.
  let found = null
  let checking = false
  async function check() {
    if (checking) return
    checking = true
    try { found = await setup.check() } catch (error) { fail(error) }
    checking = false
    if (found) pushSetup()
  }

  // The Install / Update button: the command runs in a terminal, where the user sees it, then MYRMIND checks again
  // until the program is there.
  let watching = null
  function repair(fix) {
    if (!fix.command) return vscode.env.openExternal(vscode.Uri.parse(fix.url))
    const terminal = vscode.window.createTerminal(`MYRMIND: ${fix.action.toLowerCase()} ${fix.name}`)
    terminal.show()
    terminal.sendText(fix.command)
    clearInterval(watching)
    let tries = 0
    watching = setInterval(async () => {
      if (++tries >= 120) clearInterval(watching)
      const still = await setup.requirements().catch(() => null)
      if (!still || still.fixes.some(f => f.name === fix.name)) return
      clearInterval(watching)
      vscode.window.showInformationMessage(`MYRMIND: ${fix.name} is ready.`)
      found = null
      setupError = ''
      if (views.size) handlers.ready()
    }, 5000)
  }
  context.subscriptions.push({ dispose: () => clearInterval(watching) })

  // At each launch, before the view is even opened.
  if (managed() && setup.supported()) setup.requirements().then(({ fixes }) => {
    const fix = fixes[0]
    if (fix) vscode.window.showWarningMessage(`MYRMIND: ${fix.why}.`, fix.action).then(choice => { if (choice) repair(fix) })
  }).catch(fail)

  // The first setup waits for the user; an update starts by itself and keeps their choices.
  async function prepare(m) {
    if (installing || !needsSetup() || !setup.supported()) return pushSetup()
    let choices
    if (m?.choices) {
      // Node.js and dsh are the user's to install.
      if (!found?.node || !found.found?.compatible) return pushSetup()
      // Folders and addresses are those found here, never ones sent by the view.
      choices = { dsh: found.found.dir, providers: found.providers.filter(p => m.choices.providers?.includes(p.id)).map(p => p.provider) }
    } else if (!setup.installed(engineDir) || dshProblem()) return pushSetup()
    setupError = ''
    installing = { step: 'Preparing', log: '' }
    const output = vscode.window.createOutputChannel('MYRMIND: installation')
    let last = 0
    try {
      await setup.install(engineDir, choices, step => { installing.step = step; output.appendLine(`\n== ${step}`); pushSetup() }, text => {
        output.append(text)
        installing.log = (installing.log + text).slice(-600)
        if (Date.now() - last > 1000) { last = Date.now(); pushSetup() }
      })
    } catch (error) {
      setupError = `${error.message}. Details in the “MYRMIND: installation” output.`
      output.show(true)
    }
    installing = null
    found = null
    if (needsSetup()) return pushSetup()
    handlers.ready()
  }

  function push() {
    if (needsSetup()) return pushSetup()
    // The wiki is read from the memory the person authorised: learnt once, then followed (nothing is asked here).
    if (folder() && !memoryAsked.has(folder())) { memoryAsked.add(folder()); memory.refresh(folder()).then(changed => changed && push()).catch(() => {}) }
    let config = null
    let policy = ''
    try { config = lib('config.js').load(); policy = lib('config.js').policy() } catch (error) { fail(error) }
    const s = getSession()
    post({ type: 'state', clients: lib('clients.js').status(), health: lib('health.js').read(), presets: lib('config.js').PRESETS, history: history().map(({ state, ...meta }) => meta), folder: folder() ?? null, busy: s?.busy ?? false, session: s?.state ?? null, wiki: folder() && s ? require('./session.js').wikiPages(folder(), s.state.id, memory.cached(folder())) : [], hives: folder() ? require('./session.js').hiveActivity(scratch(), [...new Set((s?.state.requests ?? []).flatMap(r => r.opened ?? []))]) : {}, projectUsage: folder() ? require('./session.js').projectUsage(scratch()) : undefined, threads: threads(), config, savedKeys: config ? config.providers.map(p => p.apiKeyEnv).filter(n => n && process.env[n]) : [], permissions: config ? lib('config.js').permissionsOf(config) : 'project', efforts: lib('efforts.js').read(), policy, skills: config ? lib('skills.js').list() : [], skillCount: config ? lib('skills.js').count() : null, quotas, loadingQuotas })
  }

  // Local agents are offered to the orchestrator only if they answer.
  async function checkLocal(force) {
    try {
      await lib('health.js').check(lib('config.js').load().agents, { force })
    } catch (error) { fail(error) }
    push()
  }

  // The runtime of a subscription is downloaded when a provider first needs it.
  let adding = null
  async function ensureRuntimes(providers) {
    const dsh = lib('dsh.js')
    const types = dsh.missing(providers)
    if (!types.length) return true
    if (adding) return false
    const list = types.map(t => `${dsh.RUNTIMES[t].name} (${dsh.RUNTIMES[t].size})`).join(' and ')
    if (await vscode.window.showWarningMessage(`MYRMIND needs to download ${list}.`, { modal: true, detail: 'Your configuration uses this subscription.' }, 'Download') !== 'Download') return false
    const output = vscode.window.createOutputChannel('MYRMIND: installation')
    try {
      adding = vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `MYRMIND: downloading ${list}` }, () => setup.addRuntimes(root(), text => output.append(text)))
      await adding
    } catch (error) {
      output.show(true)
      fail(error)
      return false
    } finally { adding = null }
    return true
  }

  // A subscription provider is useless without its client: say it when the configuration is saved.
  function warnClients(providers) {
    const clients = lib('clients.js').status()
    for (const type of new Set(providers.map(p => p.type))) {
      const c = clients[type]
      if (!c || c.found) continue
      vscode.window.showWarningMessage(`MYRMIND: this provider needs the ${c.name} client, which is not installed (${c.install}). Installation: ${c.url}`, 'Install', 'Installation page').then(choice => {
        if (!choice) return
        if (choice !== 'Install') return vscode.env.openExternal(vscode.Uri.parse(c.url))
        const terminal = vscode.window.createTerminal(`Install ${c.name}`)
        terminal.show()
        terminal.sendText(c.install, false) // typed, not run: the user presses Enter
      })
    }
  }

  // Which reasoning levels each model offers, for the picker.
  async function refreshEfforts(force) {
    try { await lib('efforts.js').refresh(lib('config.js').load().agents.filter(a => !a.disabled), { force }) } catch (error) { fail(error) }
    push()
  }

  // Read again while the view is open: a quota moves during a task and comes back hours later. No model is called.
  const QUOTA_EVERY = 3 * 60 * 1000
  const stale = () => !needsSetup() && views.size && Date.now() - (quotas?.at ?? 0) >= QUOTA_EVERY
  const quotaTimer = setInterval(() => { if (stale()) refreshQuotas() }, 30000)
  quotaTimer.unref?.()
  context.subscriptions.push({ dispose: () => clearInterval(quotaTimer) })

  async function refreshQuotas() {
    if (loadingQuotas) return
    loadingQuotas = true
    push()
    try {
      quotas = { at: Date.now(), list: await lib('quota.js').quotas(lib('config.js').load().providers) }
      lib('config.js').saveQuotas(quotas)
    } catch (error) { fail(error) }
    loadingQuotas = false
    push()
  }

  // A command line for the user's terminal: PowerShell on Windows, a POSIX shell elsewhere.
  const shellLine = (...words) => process.platform === 'win32'
    ? `& ${words.map(w => `'${w.replace(/'/g, "''")}'`).join(' ')}`
    : words.map(w => `'${w.replace(/'/g, "'\\''")}'`).join(' ')

  // Folders outside the project that the human allowed the agents to write in.
  const once = new Set() // this conversation only
  const always = () => context.workspaceState.get('writable', [])
  const inside = (dir, parent) => dir === parent || dir.startsWith(parent + path.sep)
  const SYSTEM = process.platform === 'win32'
    ? [process.env.SystemRoot, process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.ProgramData].filter(Boolean)
    : ['/usr', '/etc', '/bin', '/sbin', '/lib', '/lib64', '/proc', '/dev', '/sys', '/tmp', '/var', '/opt', '/boot', '/run', '/System', '/Library', '/Applications', '/private']
  const real = p => { try { return fs.realpathSync(p) } catch { return null } }

  // Absolute paths written in the message that lie outside the project.
  function outsideFolders(text) {
    const here = real(folder() ?? '') ?? ''
    const found = new Set()
    for (const m of text.matchAll(/(?:^|[\s"'`(])((?:~|\/|[A-Za-z]:[\\/])[^\s"'`)<>,;:]*)/g)) {
      let p = m[1].replace(/^~(?=[\\/]|$)/, require('os').homedir()).replace(/[.!?]+$/, '')
      if (!path.isAbsolute(p) || p.length < 3) continue
      if (!fs.existsSync(p) && /\.[A-Za-z0-9]{1,8}$/.test(path.basename(p))) p = path.dirname(p) // a file to create
      let resolved = real(p) ?? path.resolve(p)
      if (!fs.existsSync(resolved)) {
        // Not there yet: the existing project that contains it, else just the new folder.
        let top = resolved
        for (let up = path.dirname(top); !fs.existsSync(up); up = path.dirname(up)) top = up
        const parent = path.dirname(top)
        const project = ['.git', 'package.json', 'CLAUDE.md', '.claude'].some(f => fs.existsSync(path.join(parent, f)))
        resolved = project ? (real(parent) ?? parent) : top
      }
      if (SYSTEM.some(s => inside(resolved, s)) || inside(resolved, here) || resolved === path.parse(resolved).root) continue
      if (resolved === require('os').homedir()) continue // never the whole home
      found.add(resolved)
    }
    return [...found]
  }

  async function allowFolders(text) {
    const known = [...once, ...always()]
    const asked = outsideFolders(text).filter(d => !known.some(k => inside(d, k)))
    for (const dir of asked) {
      const exists = fs.existsSync(dir)
      const choice = await vscode.window.showWarningMessage(`Allow the agents to write in ${dir}?`,
        { modal: true, detail: `This folder is outside the open project${exists ? '' : ' and does not exist: it will be created'}. The agents will be able to create, change and delete files in it. Without permission they can only read it.` },
        'This conversation', 'Always for this project')
      if (!choice) return false
      if (!exists) fs.mkdirSync(dir, { recursive: true })
      if (choice === 'Always for this project') await context.workspaceState.update('writable', [...always(), dir])
      else once.add(dir)
    }
    return true
  }

  // Paths sent back by the view: only files we saved ourselves are passed on.
  const attached = list => (Array.isArray(list) ? list : []).filter(f => typeof f === 'string' && path.dirname(path.resolve(folder(), f)) === path.join(scratch(), 'attachments') && fs.existsSync(path.resolve(folder(), f)))
  const attachFiles = async files => {
    if (!folder()) return fail(new Error('open a project folder first'))
    try { post({ type: 'attached', files: require('./session.js').saveAttachments(folder(), files, await memory.ensure(folder())) }) } catch (error) { fail(error) }
  }

  const handlers = {
    prepare,
    attach: async () => {
      const picked = await vscode.window.showOpenDialog({ canSelectMany: true, title: 'Files to send to the agents', openLabel: 'Attach' })
      if (picked) attachFiles(picked.map(u => ({ path: u.fsPath })))
    },
    // Pasted or dropped in the view: its content, or the address of a file dragged from the explorer.
    attachData: m => attachFiles(m.files),
    attachUris: m => attachFiles(m.uris.map(u => ({ path: vscode.Uri.parse(u, true).fsPath }))),
    // Only the commands found here are run, never one sent by the view.
    fix: m => { const fix = found?.fixes.find(f => f.name === m.name); if (fix) repair(fix) },
    recheck: () => { found = null; setupError = ''; pushSetup() },
    ready: () => {
      if (needsSetup()) return setupError ? pushSetup() : prepare()
      // At each launch: is Node.js still there?
      if (managed()) setup.nodeVersion().then(version => {
        if (version) return
        setup.invalidate(engineDir)
        setupError = 'Node.js 20 or later is no longer found on this machine'
        pushSetup()
      })
      push()
      if (!quotas) refreshQuotas() // tells which accounts are connected
      checkLocal(false)
      refreshEfforts()
    },
    orchestrator: m => {
      if (session?.busy) return
      const config = lib('config.js').load()
      const efforts = lib('efforts.js')
      config.orchestrator = { ...config.orchestrator, agent: m.agent, effort: efforts.fit(m.effort, efforts.read()[m.agent]), mode: ['agent', 'subagents', 'squad'].includes(m.mode) ? m.mode : 'hive' }
      lib('config.js').save(config)
      push()
    },
    send: async m => {
      if (!folder()) return fail(new Error('open a project folder first'))
      if (!vscode.workspace.isTrusted) return fail(new Error('the folder must be trusted (Workspace Trust)'))
      if (!lib('config.js').load().agents.length) { post({ type: 'restore', text: m.text, files: m.files }); return fail(new Error('no model yet: add a provider in ⚙ Settings, then “Save”')) }
      const { permissionsOf, load } = lib('config.js')
      if (!await ensureRuntimes(load().providers)) return post({ type: 'restore', text: m.text, files: m.files })
      if (permissionsOf(load()) !== 'full' && !await allowFolders(m.text)) { post({ type: 'restore', text: m.text, files: m.files }); return vscode.window.showInformationMessage('MYRMIND: message not sent (folder not allowed).') }
      // Every mode writes its wiki in the memory the person authorised for this project: asked once, here, for all.
      let store
      try { store = await memory.ensure(folder()) } catch (error) { post({ type: 'restore', text: m.text, files: m.files }); return fail(error) }
      getSession().send(m.text, [...new Set([...once, ...always()].map(real).filter(Boolean))], attached(m.files), store)
    },
    lean: m => {
      const config = lib('config.js').load()
      config.orchestrator = { ...config.orchestrator, lean: Boolean(m.on) }
      lib('config.js').save(config)
      push()
    },
    permissions: async m => {
      const config = lib('config.js').load()
      if (session?.busy || !Object.hasOwn(lib('config.js').PERMISSIONS, m.level)) return
      if (m.level === 'full') {
        const choice = await vscode.window.showWarningMessage('Give the agents full access?', { modal: true, detail: 'The orchestrator and the agents will run any command and change any file of this computer, with internet access, without asking you. This applies to all your projects until you change it.' }, 'Give full access')
        if (choice !== 'Give full access') return
      }
      config.permissions = m.level
      delete config.claudeCommands
      lib('config.js').save(config)
      push()
    },
    steer: m => {
      if (!session?.steer(m.text, attached(m.files))) return
      // The thread gets it too: it reaches the members of a team, and wakes the orchestrator of a hive.
      const thread = session.state.requests.at(-1)?.squadThread
      if (thread && m.text.trim() && m.text.trim().length <= 600) handlers.forumPost({ id: thread, text: m.text })
    },
    stop: () => session?.stop(),
    reset: async () => {
      if (session?.busy) return
      await archiveCurrent()
      session = undefined
      once.clear()
      context.workspaceState.update('session', undefined).then(push)
    },
    historyView: m => { const h = history()[m.index]; if (h) post({ type: 'historyView', index: m.index, state: h.state }) },
    historyResume: async m => {
      if (session?.busy) return
      const list = history(), h = list[m.index]
      if (!h) return
      await archiveCurrent()
      const rest = history().filter(x => x.at !== h.at || x.title !== h.title)
      await context.workspaceState.update('history', rest)
      session = undefined
      once.clear()
      await context.workspaceState.update('session', { ...h.state, resumed: true })
      push()
    },
    historyDelete: async m => { await context.workspaceState.update('history', history().filter((_, i) => i !== m.index)); push() },
    quotas: () => { refreshQuotas(); checkLocal(true); refreshEfforts(true) },
    workers: m => {
      const config = lib('config.js').load()
      for (const model of config.models) {
        if (!Object.hasOwn(m.workers, model.id)) continue
        if (m.workers[model.id]) delete model.worker
        else model.worker = false
      }
      lib('config.js').save(config)
      push()
    },
    save: async m => {
      lib('config.js').save(m.config)
      quotas = null
      checkLocal(false)
      refreshEfforts()
      vscode.window.showInformationMessage('MYRMIND: configuration saved.')
      push()
      post({ type: 'saved' }) // the view forgets the keys typed, and asks the models again
      if (await ensureRuntimes(lib('config.js').load().providers)) warnClients(m.config.providers)
      push()
    },
    savePolicy: m => {
      lib('config.js').savePolicy(m.text)
      vscode.window.showInformationMessage('MYRMIND: policy saved, applied from the next message.')
      push()
    },
    defaultPolicy: () => post({ type: 'policy', text: lib('config.js').defaultPolicy() }),
    models: async m => {
      let reply
      try { reply = await lib('models.js').listModels(m.address, m.apiKeyEnv, m.api) } catch (error) { reply = { error: error.message } }
      post({ type: 'models', address: m.address, ...reply })
    },
    addSkill: async () => {
      const picked = await vscode.window.showOpenDialog({ canSelectFolders: true, canSelectFiles: false, canSelectMany: false, title: 'Folder of the skill (it contains SKILL.md)', openLabel: 'Add this skill' })
      if (!picked) return
      const name = lib('skills.js').add(picked[0].fsPath)
      vscode.window.showInformationMessage(`MYRMIND: skill “${name}” added to the agents.`)
      push()
    },
    removeSkill: async m => {
      const choice = await vscode.window.showWarningMessage(`Remove the skill “${m.name}”?`, { modal: true, detail: 'MYRMIND deletes its copy. The folder you added it from is not touched.' }, 'Remove')
      if (choice !== 'Remove') return
      lib('skills.js').remove(m.name)
      push()
    },
    install: () => {
      const terminal = vscode.window.createTerminal({ name: 'MYRMIND: skills + forum', env: { PATH: process.env.PATH } })
      terminal.show()
      terminal.sendText(shellLine('node', path.join(root(), 'scripts', 'install-agent-tools.js')))
    },
    login: m => {
      const agent = lib('config.js').load().providers.find(a => a.id === m.id)
      if (!agent || agent.type === 'openai') return
      const client = lib('clients.js').command(agent.type)
      if (!client) return warnClients([agent])
      const dir = lib('config.js').expand(agent.configDir)
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
      const env = agent.type === 'claude' ? { CLAUDE_CONFIG_DIR: dir } : { CODEX_HOME: dir }
      const terminal = vscode.window.createTerminal({ name: `Sign in ${agent.id}`, env: { ...env, PATH: process.env.PATH } })
      terminal.show()
      terminal.sendText(shellLine(client.file, ...client.args, ...(agent.type === 'claude' ? ['auth', 'login'] : ['login'])))
    },
    // Posted through the forum server itself: same format, lock and limits.
    forumPost: m => {
      if (!folder() || !/^[a-z0-9-]+$/.test(m.id)) return
      const child = execFile('node', [path.join(root(), 'forum', 'server.mjs')], { env: { ...process.env, FORUM_AGENT: 'human', FORUM_DIR: forumDir(), MYRMIND_STORE: memory.cached(folder())?.dir ?? '' }, cwd: folder(), timeout: 20000 }, (error, out) => {
        let result
        try { result = JSON.parse(out).result } catch {}
        if (error || !result || result.isError) fail(new Error(result?.content[0].text ?? error?.message ?? 'message not sent'))
        else post({ type: 'forumPosted' })
        push()
      })
      child.stdin.end(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'forum_post', arguments: { thread: m.id, type: 'info', message: m.text } } })}\n`)
    },
    // A path clicked in the chat. Agents often give it relative to their own folder: found by name then.
    openFile: async m => {
      const base = folder()
      if (!base || typeof m.path !== 'string') return
      const wanted = m.path.replace(/^~(?=\/)/, require('os').homedir()).replace(/^\.\//, '')
      let file = path.resolve(base, wanted)
      const isFile = f => { try { return fs.statSync(f).isFile() } catch { return false } }
      if (!isFile(file) && !path.isAbsolute(wanted)) {
        const found = await vscode.workspace.findFiles(`**/${wanted.replace(/[*?{}\[\]]/g, '?')}`, '**/node_modules/**', 2)
        if (found[0]) file = found[0].fsPath
      }
      if (!isFile(file)) return void vscode.window.showWarningMessage(`MYRMIND: no file “${m.path}” (not created yet, or moved).`)
      const line = Math.max(0, (m.line || 1) - 1)
      vscode.window.showTextDocument(vscode.Uri.file(file), { preview: true, selection: new vscode.Range(line, 0, line, 0) })
    },
    usageLog: () => {
      const s = folder() ? getSession() : null
      post({ type: 'usageLog', lines: s ? require('./session.js').usageLines(scratch(), 300, 'actions.jsonl', s.state.id) : [] })
    },
    wikiExport: async () => {
      const s = folder() ? getSession() : null
      if (!s) return
      const { wikiPages, wikiPage } = require('./session.js')
      const store = await memory.where(folder())
      const pages = wikiPages(folder(), s.state.id, store).map(p => ({ ...p, text: wikiPage(folder(), s.state.id, p.name, store) ?? '' }))
      if (!pages.length) return
      const exporter = require('./wikiexport.js')
      const title = (s.state.messages.find(m => m.who === 'user')?.text ?? 'MYRMIND wiki').split('\n')[0].slice(0, 80)
      const direct = Boolean(exporter.browser())
      const type = direct ? 'pdf' : 'html'
      const target = await vscode.window.showSaveDialog({ defaultUri: vscode.Uri.file(path.join(folder(), `wiki-${new Date().toISOString().slice(0, 10)}.${type}`)), filters: { [type.toUpperCase()]: [type] }, saveLabel: 'Export' })
      if (!target) return
      if (direct && await exporter.printPdf(target.fsPath, title, pages)) return void vscode.env.openExternal(target)
      // No browser can print by itself: its print dialog offers “Save as PDF”.
      const page = target.fsPath.replace(/\.pdf$/i, '') + (direct ? '.html' : '')
      fs.writeFileSync(page, exporter.html(title, pages, true))
      await vscode.env.openExternal(vscode.Uri.file(page))
      vscode.window.showInformationMessage('MYRMIND: in the print window of your browser, choose “Save as PDF”.')
    },
    wikiPage: async m => {
      const s = folder() ? getSession() : null
      const store = s ? await memory.where(folder()) : null
      if (s) post({ type: 'wikiPage', name: m.name, path: `${require('./session.js').wikiDir(s.state.id, store)}/${m.name}`, text: require('./session.js').wikiPage(folder(), s.state.id, m.name, store) })
    },
    copyUsageLog: async () => {
      const { count, text } = folder() ? require('./session.js').usageTable(scratch(), getSession().state.id) : { count: 0 }
      if (count) await vscode.env.clipboard.writeText(text)
      post({ type: 'copied', count })
    },
    openUsageLog: () => {
      const file = folder() && path.join(scratch(), 'actions.jsonl')
      if (file && fs.existsSync(file)) vscode.window.showTextDocument(vscode.Uri.file(file))
    },
    openThread: m => {
      if (!/^[a-z0-9-]+$/.test(m.id) || !folder()) return
      vscode.window.showTextDocument(vscode.Uri.file(path.join(forumDir(), `${m.id}.md`)))
    },
  }

  function attach(webview) {
    webview.options = { enableScripts: true, localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'media')] }
    const uri = f => webview.asWebviewUri(vscode.Uri.joinPath(context.extensionUri, 'media', f))
    const nonce = crypto.randomBytes(16).toString('base64')
    webview.html = fs.readFileSync(path.join(__dirname, 'media', 'index.html'), 'utf8')
      .replace(/\{csp\}/g, webview.cspSource).replace(/\{nonce\}/g, nonce)
      .replace('{version}', require('./package.json').version)
      .replace('{css}', uri('main.css')).replace('{js}', uri('main.js'))
    webview.onDidReceiveMessage(async m => {
      try { await handlers[m.type]?.(m) } catch (error) { fail(error) }
    })
    views.add(webview)
  }

  experimental.register(context, { memory, engine })

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider('curia.view', {
      resolveWebviewView(view) {
        attach(view.webview)
        view.onDidDispose(() => views.delete(view.webview))
      },
    }, { webviewOptions: { retainContextWhenHidden: true } }),
    vscode.commands.registerCommand('curia.open', () => {
      if (panel) return panel.reveal()
      panel = vscode.window.createWebviewPanel('curia', 'MYRMIND', vscode.ViewColumn.One, { retainContextWhenHidden: true })
      const webview = panel.webview
      attach(webview)
      panel.onDidDispose(() => { views.delete(webview); panel = undefined })
    }),
    { dispose: () => session?.stop() },
  )

  for (const pattern of ['**/.myrmind/forum/*.md', '**/.myrmind/scratch/**/*.md']) {
    const watcher = vscode.workspace.createFileSystemWatcher(pattern)
    context.subscriptions.push(watcher, watcher.onDidCreate(push), watcher.onDidChange(push), watcher.onDidDelete(push))
  }
}

module.exports = { activate, deactivate() {} }
