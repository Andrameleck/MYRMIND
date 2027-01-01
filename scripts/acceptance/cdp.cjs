// VS Code webviews are custom-scheme out-of-process iframes. Connect directly to
// the target rather than treating a stand-in page as the extension's webview.
const fs = require('node:fs')
const path = require('node:path')
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
async function connect(url) {
  const ws = new WebSocket(url)
  const pending = new Map(), contexts = new Set()
  let seq = 0
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { ws.close(); reject(new Error('CDP connection timed out')) }, 5000)
    ws.addEventListener('open', () => { clearTimeout(timer); resolve() }, { once: true })
    ws.addEventListener('error', error => { clearTimeout(timer); reject(error) }, { once: true })
  })
  ws.addEventListener('message', event => {
    const m = JSON.parse(event.data)
    if (m.method === 'Runtime.executionContextCreated' && m.params.context.auxData?.isDefault) contexts.add(m.params.context.id)
    if (m.method === 'Runtime.executionContextDestroyed') contexts.delete(m.params.executionContextId)
    if (m.method === 'Runtime.executionContextsCleared') contexts.clear()
    if (!m.id) return
    const p = pending.get(m.id)
    if (!p) return
    clearTimeout(p.timer); pending.delete(m.id)
    m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result)
  })
  ws.addEventListener('close', () => { for (const p of pending.values()) { clearTimeout(p.timer); p.reject(new Error('CDP connection closed')) }; pending.clear() })
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++seq
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout: ${method}`)) }, 10000)
    pending.set(id, { resolve, reject, timer })
    ws.send(JSON.stringify({ id, method, params }))
  })
  await send('Runtime.enable')
  return { contexts, send, close: () => ws.close() }
}
exports.connect = connect
exports.openWebview = async function (port) {
  const deadline = Date.now() + 60000
  let session, last
  while (Date.now() < deadline) {
    try {
      if (!session) {
        const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(5000) })).json()
        const target = targets.find(t => t.type === 'iframe' && /extensionId=andrameleck\.curia/i.test(t.url))
        if (target) session = await connect(target.webSocketDebuggerUrl)
      }
      if (session) for (const contextId of session.contexts) {
        const r = await session.send('Runtime.evaluate', { contextId, expression: "typeof state !== 'undefined' && !!document.querySelector('header.brand') && !!document.querySelector('#input')", returnByValue: true })
        if (!r.result?.value) continue
        return { evaluate: async (fn, arg) => {
          const expression = typeof fn === 'string' ? fn : `(${fn.toString()})(${arg === undefined ? '' : JSON.stringify(arg)})`
          const value = await session.send('Runtime.evaluate', { contextId, expression, returnByValue: true, awaitPromise: true })
          if (value.exceptionDetails) throw new Error(value.exceptionDetails.exception?.description ?? value.exceptionDetails.text)
          return value.result?.value
        }, close: () => session.close() }
      }
    } catch (error) { last = error.message }
    await sleep(200)
  }
  session?.close()
  throw new Error(`real MYRMIND webview did not render (${last ?? 'no matching execution context'})`)
}
exports.diagnose = async function (port, folder, phase) {
  try {
    const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(5000) })).json()
    fs.writeFileSync(path.join(folder, `targets-${phase}.json`), JSON.stringify(targets, null, 2))
    const target = targets.find(t => t.type === 'page' && t.url.startsWith('vscode-file:'))
    if (target) {
      const session = await connect(target.webSocketDebuggerUrl)
      try {
        const screenshot = await session.send('Page.captureScreenshot', { format: 'png' })
        fs.writeFileSync(path.join(folder, `failure-${phase}.png`), Buffer.from(screenshot.data, 'base64'))
      } finally { session.close() }
    }
  } catch (error) { console.error('CDP diagnostic:', error.message) }
}
