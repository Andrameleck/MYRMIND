// Where the time goes when a conversation is opened and a suspended mission resumed (#113): real panel code, real engine, fake
// provider, throwaway data (world.mjs). One world per repetition (a suspended mission is resumed once). Measures only.
//   node scripts/visual-harness/resume-latency.mjs [--reps 5] [--repo <path>] [--json <file>]
import { writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(`--${k}`); return i < 0 ? d : args[i + 1] }
const repo = resolve(opt('repo', join(fileURLToPath(new URL('.', import.meta.url)), '..', '..')))
const reps = Number(opt('reps', 5))
const { startWorld, releaseAll } = await import('./world.mjs')
const { cleanupAll } = await import('./host.mjs')
const EPOCH = 30000   // the evaluation period of the HIVE policy (strategies/hive/index.mjs, EVALUATION_MS)
const env = { ...process.env }
const rows = []
const until = async (fn, ms = 200000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return Date.now(); await new Promise(r => setTimeout(r, 10)) } throw new Error('timeout') }

for (let i = 0; i < reps; i++) {
  Object.assign(process.env, env)
  let w
  try {
    w = await startWorld({ repo, out: join(repo, '..', 'myrmind-harness-out') })
    const h = await w.open('dark')
    await h.waitFor(() => h.ev('(state.history ?? []).length >= 2'), 'history', 60000)
    const open = async id => {
      const calls0 = h.engineCalls.length, t0 = Date.now()
      await h.ev(`(() => { openFromHistoryOrPost((state.history ?? []).findIndex(c => c.id === ${JSON.stringify(id)})); function openFromHistoryOrPost(i) { typeof openFromHistory === 'function' ? openFromHistory(i) : acquireVsCodeApi().postMessage({ type: 'historyResume', index: i }) } return true })()`)
      const shownAt = await until(() => h.ev(`state.session?.id === ${JSON.stringify(id)}`))
      return { ms: shownAt - t0, processes: h.engineCalls.length - calls0 }
    }
    const openA = await open(w.convA)
    const openB = await open(w.convB)
    await h.waitFor(() => h.ev("[...document.querySelectorAll('#chat button')].some(b => b.textContent === 'Resume this mission' && !b.disabled)"), 'the armed button')
    const calls0 = h.engineCalls.length, requests0 = w.requests(), t0 = Date.now()
    await h.ev("[...document.querySelectorAll('#chat button')].find(b => b.textContent === 'Resume this mission').click()")
    const launched = await until(() => h.runRequests.length >= 1)
    const asked = await until(() => w.requests() > requests0)
    const run = h.engineCalls.slice(calls0).find(c => c.op === 'run')
    rows.push({ openA, openB, before: h.engineCalls.slice(calls0).filter(c => c.spawned < run.spawned).map(c => `${c.op} ${c.ended - c.spawned}`),
      alongside: h.engineCalls.slice(calls0).filter(c => c !== run && (c.ended ?? Infinity) > run.spawned && c.spawned < run.spawned + (asked - launched)).map(c => `${c.op} ${c.spawned - run.spawned}..${c.ended ? c.ended - run.spawned : "running"}`),
      events: (run.events ?? []).filter(([at]) => at <= asked - run.spawned + 100).map(([at, e]) => `${at} ${e}`),
      clickToLaunch: launched - t0, launchToRequest: asked - launched, clickToRequest: asked - t0, afterEpochBoundary: asked % EPOCH, epochsCrossed: Math.floor(asked / EPOCH) - Math.floor(launched / EPOCH) })
    console.log(JSON.stringify(rows.at(-1)))
  } catch (e) { console.log(`ERROR ${e.message}`) } finally { try { await w?.close() } catch {}; try { cleanupAll() } catch {}; try { releaseAll() } catch {} }
}
if (opt('json')) writeFileSync(opt('json'), JSON.stringify(rows, null, 1))
process.exit(0)
