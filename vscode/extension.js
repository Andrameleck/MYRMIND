// MYRMIND: one view (sidebar and tab), one engine for the four organisations. The engine is a Node process of its own
// (app/cli.mjs, inside the extension); this file finds it, asks for the consent of the memory, and hands over to panel.js.
const vscode = require('vscode')
const fs = require('fs')
const path = require('path')

function activate(context) {
  // A repository named by the user (setting, or root.txt written by scripts/install-extension.sh) wins; otherwise the
  // engine shipped inside the extension.
  const defaultRoot = () => { try { return fs.readFileSync(path.join(__dirname, 'root.txt'), 'utf8').trim() } catch { return '' } }
  const bundled = () => (fs.existsSync(path.join(__dirname, 'engine', 'app', 'cli.mjs')) ? path.join(__dirname, 'engine') : '')
  const engine = () => {
    const root = vscode.workspace.getConfiguration('myrmind').get('root') || vscode.workspace.getConfiguration('curia').get('root') || defaultRoot() || bundled()
    if (!root || !fs.existsSync(path.join(root, 'app', 'cli.mjs'))) throw new Error('MYRMIND engine not found: reinstall the extension, or set “myrmind.root” to the repository')
    return root
  }
  const memory = require('./memory').create({ engine })
  const panel = require('./panel').create(context, { engine, memory })
  let tab
  const maintenance = require('./maintenance').create({ engine, folder: () => panel.folder() })
  // A login lent to a client by a call that was interrupted is taken back at start.
  maintenance.recover()

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider('myrmind.view', {
      resolveWebviewView(view) { const detach = panel.attach(view.webview); view.onDidDispose(detach) },
    }, { webviewOptions: { retainContextWhenHidden: true } }),
    vscode.commands.registerCommand('myrmind.open', () => {
      if (tab) return tab.reveal()
      tab = vscode.window.createWebviewPanel('myrmind', 'MYRMIND', vscode.ViewColumn.One, { retainContextWhenHidden: true })
      const detach = panel.attach(tab.webview)
      tab.onDidDispose(() => { detach(); tab = undefined })
    }),
    vscode.commands.registerCommand('myrmind.deleteMarkedBackup', () => maintenance.deleteMarkedBackup()),
    vscode.commands.registerCommand('myrmind.setAsideLogin', () => maintenance.setAsideLogin()),
    { dispose: () => panel.stop() },
  )

  // The memory of the project changes under the view when an agent or the person edits it outside.
  for (const pattern of ['**/.myrmind/**/*.md']) {
    const watcher = vscode.workspace.createFileSystemWatcher(pattern)
    let timer
    const push = () => { clearTimeout(timer); timer = setTimeout(() => panel.refresh().catch(() => {}), 1500) }
    context.subscriptions.push(watcher, watcher.onDidCreate(push), watcher.onDidChange(push), watcher.onDidDelete(push))
  }
}

module.exports = { activate, deactivate() {} }
