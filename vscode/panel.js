// The view of MYRMIND: the sidebar and the tab are the same page, served by one set of handlers. The engine runs in its own
// process (app/cli.mjs); this file asks, shows and forwards. Nothing here holds a key: they go to the engine's key store.
const vscode = require('vscode')
const crypto = require('crypto')
const fs = require('fs')
const path = require('path')
const { findNode, accessesOf, call, setting } = require('./engine')

function create(context, { engine, memory }) {
  const views = new Set()
  let running = null
  let runningMission = null
  let picked = null
  let selected = null // the conversation on screen: { id, mission }
  const roots = () => (vscode.workspace.workspaceFolders ?? []).map(f => f.uri.fsPath)
  const folder = () => {
    const all = roots()
    if (picked && all.includes(picked)) return picked
    const active = vscode.window.activeTextEditor && vscode.workspace.getWorkspaceFolder(vscode.window.activeTextEditor.document.uri)?.uri.fsPath
    return active ?? all[0]
  }
  const post = message => { for (const v of views) v.postMessage(message) }
  const node = () => findNode(setting(vscode, 'node'))
  const ask = request => call(node(), engine(), { workspace: folder(), ...request }).done
  const storage = (action, args) => memory.action(folder(), action, args)
  const consent = () => memory.ensure(folder())
  const fail = error => post({ type: 'error', message: String(error?.message ?? error) })

  /** The settings that shape a mission; the configuration of the project fills the rest. */
  const configuration = () => ({ budget: setting(vscode, 'budget') ?? {}, routing: setting(vscode, 'routing') ?? {}, sessions: setting(vscode, 'sessions') ?? 'hybrid',
    cognition: setting(vscode, 'cognition') ?? {}, delegation: setting(vscode, 'delegation') ?? {}, modality: setting(vscode, 'modality') ?? 'auto' })
  const nonDefault = c => Object.fromEntries(Object.entries({ budget: c.budget, routing: c.routing, sessions: c.sessions === 'hybrid' ? undefined : c.sessions, cognition: c.cognition, delegation: c.delegation,
    modality: c.modality === 'auto' ? undefined : c.modality }).filter(([, v]) => v !== undefined && !(v && typeof v === 'object' && !Object.keys(v).length)))

  /** The first time the view opens in a project: what the original extension kept is taken over, never moved or deleted. */
  async function migrate() {
    const notes = []
    try {
      const sources = [path.join(context.globalStorageUri.fsPath, 'engine', 'config', 'providers.json'), path.join(engine(), 'config', 'providers.json')]
      const r = await ask({ op: 'config.migrate', sources })
      if (r.migrated) notes.push(`Settings taken over from ${r.from}. ${r.notes.join(' ')}`)
    } catch { /* no configuration to take over */ }
    const history = context.workspaceState.get('history', [])
    if (folder() && history.length && !context.workspaceState.get('historyTaken')) {
      try {
        if ((await memory.where(folder()))) {
          const r = await ask({ op: 'conversations.import', history })
          await context.workspaceState.update('historyTaken', true)
          if (r.added) notes.push(`${r.added} earlier conversation(s) are in the history (read only).`)
        }
      } catch { /* the memory is not authorised yet: it will be taken at the next opening */ }
    }
    if (notes.length) post({ type: 'notice', message: notes.join('\n') })
  }

  async function snapshot(extra = {}) {
    const dir = folder()
    // Node.js is the user's: it is looked for, never installed. Without it the engine can not start.
    try { node() } catch (e) { return { type: 'state', version: context.extension.packageJSON.version, folder: dir ?? null, folders: roots(), running: false, missions: [], conversations: [], archived: [], current: [], config: null, storage: null,
      problem: `${e.message} Install it from https://nodejs.org (or with your package manager), then reopen this view.`, ...extra } }
    const base = { type: 'state', version: context.extension.packageJSON.version, folder: dir ?? null, folders: roots(), running: !!running, runningMission, test: setting(vscode, 'testCommand') ?? '',
      settings: configuration(), overrides: setting(vscode, 'accesses') ?? [], ...extra }
    let known = null
    try { known = dir ? await memory.where(dir) : null } catch { /* no memory yet */ }
    const out = { ...base, storage: dir ? await storage('status').catch(() => null) : null, config: await ask({ op: 'config.get' }).catch(() => null) }
    if (dir && known) {
      out.missions = await ask({ op: 'list' }).catch(() => [])
      out.conversations = await ask({ op: 'conversations.list' }).catch(() => [])
      out.archived = await ask({ op: 'conversations.list', archived: true }).catch(() => [])
      const c = selected?.id && (out.conversations.find(x => x.id === selected.id) ?? out.archived.find(x => x.id === selected.id))
      out.conversation = c ?? null
      out.current = c?.missions?.length ? await Promise.all(c.missions.map(m => ask({ op: 'show', mission: m }).catch(() => null))).then(l => l.filter(Boolean)) : []
    }
    return out
  }
  const refresh = async extra => post(await snapshot(extra))

  async function run(request) {
    if (running) throw new Error('A mission is already running.')
    if (!vscode.workspace.isTrusted) throw new Error('Trust this workspace first: a mission writes its files and runs its test command.')
    await consent()
    const overrides = accessesOf(setting(vscode, 'accesses'))
    const body = { op: 'run', workspace: folder(), ...(overrides.length ? { accesses: overrides } : {}), ...nonDefault(configuration()), ...request }
    running = call(node(), engine(), body, event => {
      if (event.type === 'started') { selected = { id: event.conversation }; runningMission = event.mission; refresh() }
      post({ type: 'event', event })
    })
    post({ type: 'running' })
    try {
      const result = await running.done
      if (result.halted) post({ type: 'error', message: result.halted })
      if (result.status === 'PAUSED') post({ type: 'paused' })
    } finally { running = null; runningMission = null; await refresh() }
  }

  const sure = (text, ...buttons) => vscode.window.showWarningMessage(text, { modal: true }, ...buttons)
  const attached = async files => post({ type: 'attached', files: await ask({ op: 'attachments.save', files }) })

  const handlers = {
    ready: async () => { await refresh(); await migrate(); await refresh() },
    selectFolder: m => { if (roots().includes(m.folder)) { picked = m.folder; selected = null } return refresh() },
    newConversation: () => { selected = null; return refresh() },
    openConversation: m => { selected = { id: m.id }; return refresh() },
    start: m => run({ mode: m.mode, objective: m.objective, ...(m.test ? { test: m.test } : {}), ...(m.conversation ? { conversation: m.conversation } : {}), ...(m.attach?.length ? { attach: m.attach } : {}) }),
    steer: async m => { await ask({ op: 'steer', mission: runningMission, text: m.text }); post({ type: 'steered', text: m.text }) },
    pause: () => running?.pause(),
    stop: () => running?.stop(),
    resume: m => run({ mission: m.mission, conversation: selected?.id }),
    decide: async m => {
      await ask({ op: 'decide', mission: m.mission, decision: m.decision })
      if (m.decision.action === 'stop') return refresh()
      return run({ mission: m.mission })
    },
    judge: async m => { await ask({ op: 'decide', mission: m.mission, decision: { action: 'judge', task: m.evidence, note: m.verdict } }); return refresh() },
    // History: only the entry is ever removed; the missions and what they taught the project stay.
    rename: async m => { await ask({ op: 'conversations.rename', id: m.id, title: m.title }); return refresh() },
    archive: async m => { await ask({ op: 'conversations.archive', id: m.id, value: m.value }); return refresh() },
    forget: async m => {
      if (await sure('Remove this conversation from the history? Its missions and what they taught the project stay.', 'Remove') !== 'Remove') return
      await ask({ op: 'conversations.forget', id: m.id }); if (selected?.id === m.id) selected = null
      return refresh()
    },
    // Attachments: a dialog, a drop from the explorer, or data pasted/dropped from outside.
    attach: async () => {
      const picked_ = await vscode.window.showOpenDialog({ canSelectMany: true, canSelectFolders: false, openLabel: 'Attach' })
      if (picked_?.length) await attached(picked_.map(u => ({ path: u.fsPath })))
    },
    attachData: m => attached(m.files),
    attachUris: m => attached(m.uris.map(u => ({ path: vscode.Uri.parse(u, true).fsPath }))),
    // Configuration: providers and models, permissions, keys, quotas, skills, profiles.
    // A wider level of permission is never taken silently: the person confirms it, each time it is raised.
    saveConfig: async m => {
      const RANK = { project: 0, auto: 1, full: 2 }
      const before = (await ask({ op: 'config.get' })).config.permissions ?? 'project'
      const after = m.config?.permissions ?? before
      if ((RANK[after] ?? 0) > (RANK[before] ?? 0)) {
        const what = after === 'full' ? 'Let the clients of your subscriptions act with their own tools in a private copy of the project?' : 'Let the clients of your subscriptions read the project with their own tools?'
        if (await sure(`${what} Changes still go through MYRMIND's checks. You can lower this level at any time.`, 'Allow') !== 'Allow') { post({ type: 'error', message: 'The permission level was not changed.' }); return refresh() }
      }
      await ask({ op: 'config.save', config: m.config }); post({ type: 'saved' }); return refresh()
    },
    saveKey: async m => { await ask({ op: 'keys.save', name: m.name, value: m.value }); return refresh() },
    deleteKey: async m => { await ask({ op: 'keys.delete', name: m.name }); return refresh() },
    quotas: async () => post({ type: 'quotas', quotas: await ask({ op: 'quotas' }) }),
    skills: async () => post({ type: 'skills', ...(await ask({ op: 'skills.list' })) }),
    addSkill: async () => {
      const picked_ = await vscode.window.showOpenDialog({ canSelectFolders: true, canSelectFiles: false, canSelectMany: false, openLabel: 'Add this skill (a folder with SKILL.md)' })
      if (picked_?.[0]) { await ask({ op: 'skills.add', folder: picked_[0].fsPath }); return handlers.skills() }
    },
    removeSkill: async m => { await ask({ op: 'skills.remove', name: m.name }); return handlers.skills() },
    profiles: async () => post({ type: 'profiles', ...(await ask({ op: 'profiles.list' })) }),
    saveProfile: async m => { post({ type: 'profiles', ...(await ask({ op: 'profiles.save', role: m.role })) }) },
    removeProfile: async m => { post({ type: 'profiles', ...(await ask({ op: 'profiles.remove', id: m.id })) }) },
    // The memory of the project: where it is, who may see it, copies, and the wiki as Markdown.
    storage: async m => {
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
    // The knowledge of the project as one document: a PDF when a browser that can print one is installed, else a page that
    // opens the print dialog. The pages are those the engine exports (never a secret-looking one).
    wikiExport: async () => {
      if (!folder()) return
      await consent()
      const out = await storage('export', {})
      const pages = []
      const walk = (dir, prefix) => {
        for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
          if (pages.length >= 300) return
          if (e.isDirectory()) walk(path.join(dir, e.name), `${prefix}${e.name}/`)
          else if (e.isFile() && e.name.endsWith('.md') && fs.statSync(path.join(dir, e.name)).size < 200000) pages.push({ name: `${prefix}${e.name}`, text: fs.readFileSync(path.join(dir, e.name), 'utf8') })
        }
      }
      walk(out.dir, '')
      if (!pages.length) return void vscode.window.showInformationMessage('MYRMIND: no knowledge to export yet.')
      const exporter = require('./wikiexport.js')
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
    open: m => {
      const root = folder()
      const file = path.resolve(root, m.path)
      if (file.startsWith(root + path.sep)) return vscode.window.showTextDocument(vscode.Uri.file(file))
    },
  }

  function attach(webview, view = null) {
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
  return { attach, refresh, handlers, stop: () => running?.stop(), folder }
}

module.exports = { create }
