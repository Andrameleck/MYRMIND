// End-to-end test of a packaged extension, without VS Code, account or key:
//   node scripts/ci/test-extension.js <unzipped vsix>/extension
// 1. loads the extension with a stand-in for the vscode API, clicks "Start" and waits for the setup;
// 2. runs one mission against a fake model server that asks the agent to write a file.
// Node.js and dsh must be installed, as for a user: npm install -g @deepseek-ai/dsh@<version of lib/dsh.js>
const fs = require('fs')
const http = require('http')
const os = require('os')
const path = require('path')
const Module = require('module')

const ext = path.resolve(process.argv[2])
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'curia-test-'))
const storage = path.join(work, 'storage')
const project = path.join(work, 'project')
// The profiles of dsh link to the engine under test, which is deleted afterwards: never those of the machine.
process.env.DSH_HOME = path.join(work, 'dsh')
fs.mkdirSync(project)

const fail = message => { console.error(`FAIL: ${message}`); process.exit(1) }
setTimeout(() => fail('timeout'), 20 * 60 * 1000).unref()

// ---- stand-in for the vscode API ----
const noop = () => ({ dispose() {} })
const uri = p => ({ fsPath: p, toString: () => p })
let provider
const vscode = {
  workspace: { getConfiguration: () => ({ get: () => '' }), workspaceFolders: [{ uri: uri(project) }], createFileSystemWatcher: () => ({ onDidCreate: noop, onDidChange: noop, onDidDelete: noop, dispose() {} }) },
  window: {
    registerWebviewViewProvider: (id, p) => { provider = p; return noop() },
    createOutputChannel: () => ({ append: t => process.stdout.write(t), appendLine: t => console.log(t), show() {} }),
    showErrorMessage: m => { console.log('error popup:', m); return Promise.resolve() },
    showInformationMessage: () => Promise.resolve(),
    showWarningMessage: m => { console.log('warning popup:', m); return Promise.resolve() },
  },
  commands: { registerCommand: noop },
  Uri: { joinPath: (u, ...p) => uri(path.join(u.fsPath, ...p)), file: uri, parse: uri },
  env: {},
}
const load = Module._load
Module._load = function (name, ...rest) { return name === 'vscode' ? vscode : load.call(this, name, ...rest) }

function install() {
  const store = new Map()
  const memory = { get: (k, d) => store.has(k) ? store.get(k) : d, update: (k, v) => { store.set(k, v); return Promise.resolve() } }
  require(path.join(ext, 'extension.js')).activate({ globalState: memory, workspaceState: memory, globalStorageUri: uri(storage), extensionUri: uri(ext), subscriptions: [] })
  return new Promise(resolve => {
    let receive
    let done = false
    let clicked = false
    provider.resolveWebviewView({ onDidDispose: noop, webview: {
      asWebviewUri: u => u, cspSource: 'x',
      onDidReceiveMessage: f => { receive = f },
      postMessage: m => {
        if (m.type === 'setup' && m.error) fail(m.error)
        if (m.type === 'setup' && !m.supported) fail('system reported as unsupported')
        if (m.type === 'setup' && m.found && !clicked) {
          clicked = true
          console.log('setup screen:', JSON.stringify(m.found))
          if (!m.found.node || !m.found.found?.compatible) fail('Node.js or a compatible dsh is not detected')
          setImmediate(() => receive({ type: 'prepare', choices: { providers: [] } }))
        }
        if (m.type === 'state' && m.config && !done) { done = true; resolve() }
      },
    } })
    receive({ type: 'ready' })
  })
}

// ---- fake model server: first asks for a command, then reports its result ----
function mockServer() {
  const server = http.createServer((req, res) => {
    let body = ''
    req.on('data', d => { body += d })
    req.on('end', () => {
      if (req.url.endsWith('/models')) return res.end(JSON.stringify({ data: [{ id: 'mock-model' }] }))
      const { messages = [], tools = [] } = JSON.parse(body || '{}')
      const result = messages.filter(m => m.role === 'tool').pop()
      const shell = tools.map(t => t.function.name).find(n => ['bash', 'pwsh', 'powershell'].includes(n))
      if (!result) console.log('shell tool offered to the model:', shell ?? `none among ${tools.map(t => t.function.name).join(', ')}`)
      const delta = result || !shell
        ? { content: `TOOL RESULT: ${JSON.stringify(result?.content ?? 'no shell tool').slice(0, 800)}` }
        : { tool_calls: [{ index: 0, id: 'c1', type: 'function', function: { name: shell, arguments: JSON.stringify({ command: 'echo curia-works > proof.txt', description: 'write a proof file' }) } }] }
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      const send = (d, finish) => res.write(`data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 0, model: 'mock-model', choices: [{ index: 0, delta: d, finish_reason: finish }] })}\n\n`)
      send({ role: 'assistant', ...delta }, null)
      send({}, delta.tool_calls ? 'tool_calls' : 'stop')
      res.end('data: [DONE]\n\n')
    })
  })
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server.address().port)))
}

async function mission() {
  const engine = path.join(storage, 'engine')
  const port = await mockServer()
  fs.writeFileSync(path.join(engine, 'config', 'providers.json'), JSON.stringify({
    orchestrator: { agent: 'mock', effort: 'low', mode: 'agent' },
    providers: [{ id: 'mockapi', type: 'openai', baseURL: `http://127.0.0.1:${port}/v1`, apiKeyEnv: '' }],
    models: [{ id: 'mock', provider: 'mockapi', model: 'mock-model', cost: 'free' }],
  }))
  const { Session } = require(path.join(ext, 'session.js'))
  let session
  await new Promise(resolve => {
    session = new Session(engine, project, undefined, () => { if (session && !session.busy) resolve() })
    session.send('say it works')
  })
  for (const m of session.state.messages) console.log(`[${m.who}] ${String(m.text).slice(0, 1000)}`)
  const proof = path.join(project, 'proof.txt')
  if (!fs.existsSync(proof)) fail('the agent did not write the file')
  // Windows PowerShell may write UTF-16: ignore the zero bytes.
  if (!fs.readFileSync(proof, 'utf8').replaceAll('\0', '').includes('curia-works')) fail('unexpected file content')
}

;(async () => {
  console.log(`== install (${process.platform}-${process.arch})`)
  await install()
  console.log('== mission')
  await mission()
  console.log('PASS')
  // The installation weighs more than a gigabyte: do not leave it in the temporary folder.
  try { fs.rmSync(work, { recursive: true, force: true }) } catch {}
  process.exit(0)
})().catch(error => fail(error.stack))
