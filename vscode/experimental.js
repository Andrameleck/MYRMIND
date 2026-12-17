// The experimental missions: the new core, behind a setting, beside the four modes that stay as they are.
// The engine runs in its own Node process (app/cli.mjs); this file only shows and forwards.
const vscode = require('vscode')
const { spawn, execFileSync } = require('child_process')
const crypto = require('crypto')
const fs = require('fs')
const os = require('os')
const path = require('path')

const LOGINS = { codex: path.join(os.homedir(), '.local', 'share', 'myrmind', 'codex-home'), claude: path.join(os.homedir(), '.local', 'share', 'myrmind', 'claude-config') }

/** A node recent enough for node:sqlite. The extension host's own may not be. */
function findNode(wanted) {
  for (const file of [wanted, 'node'].filter(Boolean)) {
    try {
      const [major, minor] = execFileSync(file, ['-p', 'process.versions.node'], { encoding: 'utf8' }).trim().split('.').map(Number)
      if (major > 22 || (major === 22 && minor >= 13)) return file
    } catch {}
  }
  throw new Error('Experimental missions need Node.js 22.13 or later (setting “curia.experimental.node”).')
}

/** Declared accesses, with the login directory MYRMIND keeps for itself when none is given. */
const accessesOf = list => (list ?? []).map(a => ({ ...a, ...(LOGINS[a.backend] && !a.loginDir ? { loginDir: LOGINS[a.backend] } : {}) }))

function call(node, engine, request, onEvent = () => {}) {
  const child = spawn(node, [path.join(engine, 'app', 'cli.mjs')], { env: { ...process.env, NODE_NO_WARNINGS: '1' } })
  const done = new Promise((resolve, reject) => {
    let buffer = ''
    let errors = ''
    let answered = false
    child.stdout.on('data', d => {
      const lines = (buffer += d).split('\n')
      buffer = lines.pop()
      for (const line of lines) {
        let m
        try { m = JSON.parse(line) } catch { continue }
        if (m.type === 'result') { answered = true; resolve(m.result) } else if (m.type === 'error') { answered = true; reject(new Error(m.message)) } else onEvent(m)
      }
    })
    child.stderr.on('data', d => { errors = (errors + d).slice(-2000) })
    child.on('error', reject)
    child.on('close', () => { if (!answered) reject(new Error(errors.trim() || 'the mission process ended without an answer')) })
  })
  child.stdin.on('error', () => {})
  child.stdin.write(`${JSON.stringify(request)}\n`)
  return { done, stop: () => child.kill('SIGTERM'), pause: () => child.kill('SIGUSR2') }
}

function register(context, { engine }) {
  let panel
  let running = null
  const settings = () => vscode.workspace.getConfiguration('curia.experimental')
  const folder = () => vscode.workspace.workspaceFolders?.[0]?.uri.fsPath
  const post = message => panel?.webview.postMessage(message)
  const node = () => findNode(settings().get('node'))
  const ask = request => call(node(), engine(), { workspace: folder(), ...request }).done

  /** What the person configures, in the form the panel edits and the service reads. */
  const configuration = () => ({ accesses: settings().get('accesses') ?? [], budget: settings().get('budget') ?? {}, routing: settings().get('routing') ?? {}, sessions: settings().get('sessions') ?? 'hybrid',
    cognition: settings().get('cognition') ?? {}, delegation: settings().get('delegation') ?? {}, modality: settings().get('modality') ?? 'auto' })

  async function refresh(mission) {
    post({ type: 'state', folder: folder() ?? null, running: !!running, configuration: configuration(),
      test: settings().get('testCommand') ?? '', missions: folder() ? await ask({ op: 'list' }) : [], current: mission && folder() ? await ask({ op: 'show', mission }) : null })
  }

  async function run(request) {
    if (running) throw new Error('A mission is already running.')
    if (!vscode.workspace.isTrusted) throw new Error('Trust this workspace first: a mission writes its files and runs its test command.')
    const accesses = accessesOf(settings().get('accesses'))
    if (!accesses.length) throw new Error('Declare a model access in the Configuration tab (setting “curia.experimental.accesses”).')
    const c = configuration()
    running = call(node(), engine(), { op: 'run', workspace: folder(), accesses, budget: c.budget, routing: c.routing, sessions: c.sessions, cognition: c.cognition, delegation: c.delegation, modality: c.modality, ...request }, event => post({ type: 'event', event }))
    post({ type: 'running' })
    let mission = request.mission
    try {
      const result = await running.done
      mission = result.mission
      if (result.halted) post({ type: 'error', message: result.halted })
      if (result.status === 'PAUSED') post({ type: 'paused' })
    } finally {
      running = null
      await refresh(mission)
    }
  }

  const handlers = {
    ready: () => refresh(),
    show: m => refresh(m.mission),
    start: m => run({ mode: m.mode, objective: m.objective, ...(m.test ? { test: m.test } : {}), ...(m.modality ? { modality: m.modality } : {}), ...(m.routing?.policy ? { routing: m.routing } : {}) }),
    // What the person set in the panel is kept in their settings: one place for the panel and the settings page.
    save: async m => {
      const keys = ['accesses', 'budget', 'routing', 'sessions', 'cognition', 'delegation', 'modality']
      for (const key of keys) if (m.values[key] !== undefined) await settings().update(key, m.values[key], vscode.ConfigurationTarget.Global)
      post({ type: 'saved' })
      return refresh()
    },
    pause: () => running?.pause(),
    resume: m => run({ mission: m.mission }),
    stop: () => running?.stop(),
    decide: async m => {
      await ask({ op: 'decide', mission: m.mission, decision: m.decision })
      // A decision is taken to let the mission go on.
      if (m.decision.action === 'stop') return refresh(m.mission)
      return run({ mission: m.mission })
    },
    open: m => {
      const root = folder()
      const file = path.resolve(root, m.path)
      if (file.startsWith(root + path.sep)) return vscode.window.showTextDocument(vscode.Uri.file(file))
    },
  }

  context.subscriptions.push(vscode.commands.registerCommand('curia.experimental', () => {
    if (!settings().get('newCore')) return vscode.window.showInformationMessage('MYRMIND: turn on “curia.experimental.newCore” to try the new missions.')
    if (panel) return panel.reveal()
    panel = vscode.window.createWebviewPanel('curiaExperimental', 'MYRMIND (experimental)', vscode.ViewColumn.One, { enableScripts: true, retainContextWhenHidden: true })
    const nonce = crypto.randomBytes(16).toString('base64')
    panel.webview.html = fs.readFileSync(path.join(__dirname, 'media', 'mission.html'), 'utf8').replace(/\{nonce\}/g, nonce)
    panel.webview.onDidReceiveMessage(async m => {
      try { await handlers[m.type]?.(m) } catch (error) { post({ type: 'error', message: error.message }) }
    })
    panel.onDidDispose(() => { panel = undefined })
  }), { dispose: () => running?.stop() })
}

module.exports = { register, findNode, accessesOf, call }
