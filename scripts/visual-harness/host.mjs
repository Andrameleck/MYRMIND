// The real extension code (vscode/panel.js, vscode/memory.js, the page vscode/media/*, the real engine) behind a STAND-IN for the `vscode` module, shown in a headless Firefox. Experimental harness.
// What is real: panel.js and its handlers, the page (HTML, CSS, JS, its content security policy), the engine process (app/cli.mjs) with the fake provider. What is NOT VS Code: the host window, the webview iframe,
// the notifications, the theme (variables below are an APPROXIMATION of Dark Modern / Light Modern), the keyboard. A pass here says nothing about those.
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { basename, join } from 'node:path'
import Module from 'node:module'
import { connect } from './bidi.mjs'
const REAL_HOME = process.env.REAL_HOME ?? process.env.HOME
// what a host started and has not yet released (browser, profile, server): released by close(), or by cleanupAll() when a host failed half-way or the run is interrupted
const live = new Set()
// the browser is stopped before its profile is removed
export const cleanupAll = () => { for (const f of [...live].reverse()) { try { f() } catch {} live.delete(f) } }

export const THEMES = {
  dark: { 'editor-background': '#1f1f1f', foreground: '#cccccc', 'sideBar-background': '#181818', 'button-background': '#0078d4', 'button-foreground': '#ffffff', 'button-secondaryBackground': '#313131', 'button-secondaryForeground': '#ffffff', 'input-background': '#313131', 'input-border': '#3c3c3c', 'input-foreground': '#cccccc', 'panel-border': '#2b2b2b', 'widget-border': '#313131', descriptionForeground: '#9d9d9d', 'textLink-foreground': '#4daafc', focusBorder: '#0078d4', 'badge-background': '#616161', 'badge-foreground': '#ffffff', 'dropdown-background': '#313131', 'editorWidget-background': '#202020', 'list-hoverBackground': '#2a2d2e', 'toolbar-hoverBackground': '#5a5d5e50', 'textCodeBlock-background': '#2b2b2b', 'editorWarning-foreground': '#cca700', errorForeground: '#f85149' },
  light: { 'editor-background': '#ffffff', foreground: '#3b3b3b', 'sideBar-background': '#f8f8f8', 'button-background': '#005fb8', 'button-foreground': '#ffffff', 'button-secondaryBackground': '#e5e5e5', 'button-secondaryForeground': '#3b3b3b', 'input-background': '#ffffff', 'input-border': '#cecece', 'input-foreground': '#3b3b3b', 'panel-border': '#e5e5e5', 'widget-border': '#e5e5e5', descriptionForeground: '#717171', 'textLink-foreground': '#005fb8', focusBorder: '#005fb8', 'badge-background': '#cccccc', 'badge-foreground': '#3b3b3b', 'dropdown-background': '#ffffff', 'editorWidget-background': '#f8f8f8', 'list-hoverBackground': '#f2f2f2', 'toolbar-hoverBackground': '#b8b8b850', 'textCodeBlock-background': '#f2f2f2', 'editorWarning-foreground': '#bf8803', errorForeground: '#e51400' },
}
// Applied through the CSSOM (style.setProperty): the page's content security policy forbids injected <style> elements, as it does in VS Code, which provides these variables itself.
const themeJs = name => `(() => { const root = document.documentElement; const vars = ${JSON.stringify({ ...Object.fromEntries(Object.entries(THEMES[name]).map(([k, v]) => [`--vscode-${k}`, v])), '--vscode-font-family': 'system-ui, sans-serif', '--vscode-font-size': '13px', '--vscode-editor-font-family': 'monospace' })}; for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v); root.style.setProperty('background', ${JSON.stringify(THEMES[name]['sideBar-background'])}); const body = document.body; if (body) { body.classList.remove('vscode-dark', 'vscode-light'); body.classList.add('vscode-${name}'); body.style.setProperty('color', ${JSON.stringify(THEMES[name].foreground)}); body.style.setProperty('background-color', 'transparent') } })()`

/** @param {{repo: string, workspace: string, root: string, theme?: string}} o */
export async function startHost({ repo, workspace, root, theme = 'dark', latencyMs = 0 }) {
  const notes = [], logs = [], seenByHost = [], posted = [], fromPage = []
  const U = p => ({ fsPath: p, path: p, scheme: 'file', toString: () => `file://${p}` })
  const Uri = { file: U, parse: s => U(decodeURIComponent(new URL(s).pathname)), joinPath: (b, ...a) => U(join(b.fsPath, ...a)) }
  let answer; const note = kind => async (text, ...rest) => { notes.push([kind, String(text)]); return kind === 'warning' ? answer : undefined }   // `answer`: what a person would click in a modal (set by setAnswer)
  const vscodeStub = { Uri, ViewColumn: { One: 1 }, Range: class {},
    window: { createOutputChannel: () => ({ appendLine: l => logs.push(String(l)), dispose() {} }), showWarningMessage: note('warning'), showInformationMessage: note('info'), showErrorMessage: note('error'), activeTextEditor: undefined, showOpenDialog: async () => undefined, createTerminal: () => ({ show() {}, sendText() {} }) },
    workspace: { workspaceFolders: [{ uri: U(workspace) }], isTrusted: true, getConfiguration: () => ({ get: () => undefined, inspect: () => undefined }), getWorkspaceFolder: () => undefined },
    env: { openExternal: async () => true, clipboard: { writeText: async () => {} } }, commands: { executeCommand: async () => {} } }
  const load = Module._load; Module._load = function (request, ...rest) { return request === 'vscode' ? vscodeStub : load.call(this, request, ...rest) }
  const require = createRequire(join(repo, 'vscode', 'panel.js'))
  for (const k of Object.keys(require.cache)) if (k.startsWith(join(repo, 'vscode') + '/')) delete require.cache[k]   // a reopened host gets its own stand-in module and its own state
  // record what the panel asks of the engine (no secret in a run request: it names an access, a mode, a mission)
  // every engine call (a process of its own) with its start and end, for the latency diagnosis: the operation name only, never a body
  const runRequests = [], engineCalls = []; const cp = require('child_process'); const spawnOrig = cp.spawn
  cp.spawn = (...a) => { const t0 = Date.now(); const c = spawnOrig(...a); const rec = { op: null, spawned: t0, written: null, ended: null }; engineCalls.push(rec); c.on('close', () => { rec.ended = Date.now() }); if (c.stdin) { const w = c.stdin.write.bind(c.stdin); c.stdin.write = (d, ...r) => { try { const j = JSON.parse(String(d)); rec.op = j.op; rec.written = Date.now(); if (j.op === 'run') { runRequests.push(j); rec.events = []; let rest = ''; c.stdout.on('data', chunk => { const lines = (rest + chunk).split('\n'); rest = lines.pop(); for (const l of lines) try { const e = JSON.parse(l); rec.events.push([Date.now() - rec.spawned, e.event ?? e.type]) } catch {} }) } } catch {} return w(d, ...r) } } return c }
  const memory = require('./memory').create({ engine: () => repo })
  const memento = new Map()
  const context = { extensionUri: U(join(repo, 'vscode')), extension: { packageJSON: JSON.parse(readFileSync(join(repo, 'vscode', 'package.json'), 'utf8')) }, globalStorageUri: U(join(root, 'globalStorage')), workspaceState: { get: (k, d) => memento.get(k) ?? d, update: async (k, v) => void memento.set(k, v) }, subscriptions: [] }
  const panel = require('./panel').create(context, { engine: () => repo, memory })

  // the page is served from loopback; its origin is the webview's `cspSource`, so the real content security policy applies
  const media = join(repo, 'vscode', 'media'); let html = ''
  const server = createServer((req, res) => {
    if (req.url === '/') { res.setHeader('content-type', 'text/html'); return res.end(html) }
    try { const f = join(media, decodeURIComponent(req.url.replace(/^\/media\//, '')).replace(/\.\.+/g, '')); res.setHeader('content-type', f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'text/javascript' : f.endsWith('.svg') ? 'image/svg+xml' : f.endsWith('.png') ? 'image/png' : 'application/octet-stream'); res.end(readFileSync(f)) } catch { res.statusCode = 404; res.end() }
  })
  await new Promise(r => server.listen(0, '127.0.0.1', r)); const origin = `http://127.0.0.1:${server.address().port}`; live.add(() => server.close())
  // Firefox (a snap, with its own confinement) in headless mode, with a THROWAWAY profile that does not phone home; it is given the real HOME only because the snap needs it to find its own folders
  const profile = mkdtempSync(join(REAL_HOME, 'snap', 'firefox', 'common', 'myrmind-harness-')); console.log(`@@temp ${JSON.stringify(profile)}`)    // announced to run.mjs, which removes it if this process is killed from outside
  live.add(() => rmSync(profile, { recursive: true, force: true }))
  writeFileSync(join(profile, 'user.js'), ['app.normandy.enabled', 'datareporting.healthreport.uploadEnabled', 'toolkit.telemetry.enabled', 'browser.newtabpage.enabled', 'extensions.update.enabled', 'app.update.enabled', 'messaging-system.rsexperimentloader.enabled'].map(k => `user_pref("${k}", false);`).join('\n') + '\nuser_pref("browser.shell.checkDefaultBrowser", false);\n')
  const ff = spawn('firefox', ['--headless', '--no-remote', '--profile', profile, '--remote-debugging-port', '0', 'about:blank'], { env: { ...process.env, HOME: REAL_HOME }, stdio: ['ignore', 'pipe', 'pipe'] })
  live.add(() => ff.kill('SIGKILL'))
  const wsUrl = await new Promise((res, rej) => { let b = ''; const on = d => { b += d; const m = /WebDriver BiDi listening on (ws:\/\/\S+)/.exec(b); if (m) res(m[1]) }; ff.stdout.on('data', on); ff.stderr.on('data', on); ff.on('exit', c => rej(new Error(`browser exited (${c}): ${b.slice(-300)}`))); setTimeout(() => rej(new Error('the browser did not report its endpoint')), 30000) })
  const bidi = await connect(`${wsUrl}/session`)
  await bidi.send('session.new', { capabilities: {} }); await bidi.send('session.subscribe', { events: ['script.message'] })
  const ctx = (await bidi.send('browsingContext.getTree', {})).contexts[0].context
  await bidi.send('browsingContext.setViewport', { context: ctx, viewport: { width: 480, height: 900 } })
  // what VS Code provides to a webview: acquireVsCodeApi and the theme variables (injected before the page's own scripts)
  await bidi.send('script.addPreloadScript', { arguments: [{ type: 'channel', value: { channel: 'toHost' } }], functionDeclaration: `(channel) => {
    window.acquireVsCodeApi = () => { let s; return { postMessage: m => channel(JSON.stringify(m)), getState: () => s, setState: v => { s = v } } };
    const apply = () => { ${themeJs(theme)} };
    document.addEventListener('readystatechange', apply); document.addEventListener('DOMContentLoaded', apply); apply() }` })
  const listeners = []; let ready = false; const queue = []
  const evalIn = expression => bidi.send('script.evaluate', { expression, target: { context: ctx }, awaitPromise: true, resultOwnership: 'none' })
  // optional artificial latency of the host's answers (a slow engine or a slow remote): each message is delivered `latencyMs` after it was posted, order kept (not queued one after the other)
  let lastDue = 0
  const delayed = m => { const due = Math.max(Date.now() + latencyMs, lastDue + 1); lastDue = due; return new Promise(r => setTimeout(r, Math.max(0, due - Date.now()))).then(() => deliver(m)) }
  const deliver = m => evalIn(`window.dispatchEvent(new MessageEvent('message', { data: ${JSON.stringify(m)} }))`)
  bidi.on('script.message', p => { if (p.channel !== 'toHost') return; const m = JSON.parse(p.data.value); seenByHost.push(m.type); fromPage.push({ ...m, at: Date.now() }); if (m.type === 'ready') { ready = true; queue.splice(0).forEach(deliver) } listeners.forEach(l => l(m)) })
  const webview = { options: {}, cspSource: origin, asWebviewUri: u => ({ toString: () => `${origin}/media/${basename(u.fsPath)}` }), set html(v) { html = v }, get html() { return html },
    postMessage: async m => { posted.push(m.type === 'state' ? `state(busy=${m.busy})` : m.type); ready ? await delayed(m) : queue.push(m); return true }, onDidReceiveMessage: l => { listeners.push(l); return { dispose() {} } } }
  const detach = panel.attach(webview)
  await bidi.send('browsingContext.navigate', { context: ctx, url: `${origin}/`, wait: 'complete' })

  const ev = async expression => { const r = await evalIn(`(async () => JSON.stringify(await (${expression})))()`); if (r.type === 'exception') throw new Error(r.exceptionDetails?.text ?? 'page error'); return r.result.type === 'string' ? JSON.parse(r.result.value) : undefined }
  const api = {
    notes, logs, seenByHost, posted, fromPage, runRequests, engineCalls, panel, ev, setAnswer: a => { answer = a },
    text: sel => ev(`document.querySelector(${JSON.stringify(sel)})?.innerText ?? null`),
    count: sel => ev(`document.querySelectorAll(${JSON.stringify(sel)}).length`),
    click: sel => ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) throw new Error('no element: ${sel.replace(/'/g, '')}'); e.click(); return true })()`),
    clickText: (sel, text, nth = 0) => ev(`(() => { const l = [...document.querySelectorAll(${JSON.stringify(sel)})].filter(e => e.innerText.includes(${JSON.stringify(text)})); const e = l[${nth}]; if (!e) throw new Error('no ' + ${JSON.stringify(sel)} + ' with ' + ${JSON.stringify(text)}); e.click(); return true })()`),
    waitFor: async (fn, what, ms = 15000) => { const end = Date.now() + ms; let last; while (Date.now() < end) { try { last = await fn(); if (last) return last } catch (e) { last = e.message } await new Promise(r => setTimeout(r, 100)) } throw new Error(`timeout waiting for ${what} (last: ${String(last).slice(0, 200)})`) },
    setTheme: name => ev(`(${themeJs(name)}, true)`),
    // real keystrokes (BiDi input), not an assignment to the field: the page sees what it sees when a person types
    // a real pointer click at viewport coordinates: it lands on whatever is THERE at that moment (overlay, button, nothing)
    setViewport: (width, height) => bidi.send('browsingContext.setViewport', { context: ctx, viewport: { width, height } }),
    pointClick: (x, y) => bidi.send('input.performActions', { context: ctx, actions: [{ type: 'pointer', id: 'm', parameters: { pointerType: 'mouse' }, actions: [{ type: 'pointerMove', x: Math.round(x), y: Math.round(y) }, { type: 'pointerDown', button: 0 }, { type: 'pointerUp', button: 0 }] }] }),
    typeText: async (sel, str) => { await ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) throw new Error('no field'); e.focus(); return document.activeElement === e })()`).then(ok => { if (!ok) throw new Error('the field did not take the focus') })
      await bidi.send('input.performActions', { context: ctx, actions: [{ type: 'key', id: 'k', actions: [...str].flatMap(c => [{ type: 'keyDown', value: c }, { type: 'keyUp', value: c }]) }] }) },
    pressEnter: () => bidi.send('input.performActions', { context: ctx, actions: [{ type: 'key', id: 'k', actions: [{ type: 'keyDown', value: '\uE007' }, { type: 'keyUp', value: '\uE007' }] }] }),
    reload: async () => { ready = false; await bidi.send('browsingContext.navigate', { context: ctx, url: `${origin}/`, wait: 'complete' }) },
    screenshot: async file => { const { data } = await bidi.send('browsingContext.captureScreenshot', { context: ctx, origin: 'viewport' }); mkdirSync(join(file, '..'), { recursive: true }); writeFileSync(file, Buffer.from(data, 'base64')) },
    close: async () => { cp.spawn = spawnOrig; detach(); panel.stop?.(); bidi.close(); ff.kill('SIGTERM'); await new Promise(r => setTimeout(r, 1500)); rmSync(profile, { recursive: true, force: true }); server.close(); Module._load = load },
  }
  return api
}
