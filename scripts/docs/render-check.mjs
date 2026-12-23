// Renders every SVG of docs/diagrams/current in a local headless Chromium (Chrome DevTools Protocol), in light and dark colour schemes and at several widths,
// and writes PNG files to a directory, for a human to look at. Not part of the CI (needs a local browser).
// Usage: node scripts/docs/render-check.mjs <outDir> [path to chrome-headless-shell]
import { readdirSync, writeFileSync, mkdirSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { join, resolve } from 'node:path'

const outDir = resolve(process.argv[2] ?? 'render'); mkdirSync(outDir, { recursive: true })
const chrome = process.argv[3] ?? process.env.CHROME_HEADLESS
if (!chrome) throw new Error('give the path of chrome-headless-shell (or set CHROME_HEADLESS)')
const dir = resolve('docs/diagrams/current')
const port = 9300 + Math.floor(Math.random() * 500)
const proc = spawn(chrome, ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', `--remote-debugging-port=${port}`, 'about:blank'], { stdio: 'ignore' })
const sleep = ms => new Promise(r => setTimeout(r, ms))
let target
for (let i = 0; i < 50 && !target; i++) { try { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page') } catch { await sleep(200) } }
const ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r)
let id = 0; const pending = new Map()
ws.onmessage = e => { const m = JSON.parse(e.data); pending.get(m.id)?.(m); pending.delete(m.id) }
const cdp = (method, params = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })) })
for (const file of readdirSync(dir).filter(f => f.endsWith('.svg'))) {
  for (const scheme of ['light', 'dark']) for (const width of [360, 900]) {
    await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] })
    await cdp('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: false })
    await cdp('Page.navigate', { url: `file://${join(dir, file)}` }); await sleep(250)
    const shot = await cdp('Page.captureScreenshot', { format: 'png' })
    writeFileSync(join(outDir, `${file.replace('.svg', '')}-${scheme}-${width}.png`), Buffer.from(shot.result.data, 'base64'))
  }
}
ws.close(); proc.kill()
console.log('rendered to', outDir)
