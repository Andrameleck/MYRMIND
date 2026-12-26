// Latency diagnosis of the panel (#113 axis 2): measures, with the real panel code, the real engine process and the stand-in provider only,
// how long an action takes from the message the page posts to the state the host sends back, and where the time goes (one engine process per call).
// Measures; changes nothing. No real provider, throwaway data (world.mjs). Run: node scripts/visual-harness/latency.mjs [--reps 5] [--repo <path>] [--json <file>]
import { spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const args = process.argv.slice(2)
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i < 0 ? d : args[i + 1] }
const here = fileURLToPath(new URL('.', import.meta.url))
const repo = resolve(opt('repo', join(here, '..', '..')))
const reps = Number(opt('reps', 5))
const { startWorld, releaseAll } = await import('./world.mjs')
const { cleanupAll } = await import('./host.mjs')
const sleep = ms => new Promise(r => setTimeout(r, ms))
const median = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null }
const results = []
let w
const stop = async () => { try { await w?.close() } catch {} try { cleanupAll() } catch {} try { releaseAll() } catch {}; process.exit(130) }
process.on('SIGTERM', stop); process.on('SIGINT', stop)

try {
  w = await startWorld({ repo, out: join(repo, '..', 'myrmind-harness-out') })
  const h = await w.open('dark')
  await h.waitFor(() => h.ev('!!state.config'), 'the first state')
  await sleep(1500)

  // bare costs for reference (same environment as the panel's engine calls: throwaway HOME and data)
  const bare = (label, argv) => { const ms = []; for (let i = 0; i < reps; i++) { const t = Date.now(); spawnSync(process.execPath, argv, { input: '{"op":"config.get"}', env: process.env }); ms.push(Date.now() - t) } results.push({ what: `bare: ${label}`, median_ms: median(ms), all_ms: ms }) }
  bare('node -e 0', ['-e', '0'])
  bare('engine config.get (one process)', [join(repo, 'app', 'cli.mjs')])

  // one action: the page posts a message; wait for the first state the host sends after it, then for the engine to be quiet
  const post = m => h.ev(`(() => { acquireVsCodeApi().postMessage(${JSON.stringify(m)}); return true })()`)
  const measure = async (what, message, { before } = {}) => {
    if (before) await before()
    const calls0 = h.engineCalls.length, posted0 = h.posted.length, t0 = Date.now()
    let firstState = null, seen = posted0
    await post(message)
    const stamp = setInterval(() => { for (; seen < h.posted.length; seen++) if (/^(state|historyRemoved)/.test(String(h.posted[seen])) && firstState === null) firstState = Date.now() }, 2)
    let quietSince = Date.now(), n = h.engineCalls.length
    while (Date.now() - quietSince < 600 && Date.now() - t0 < 60000) { await sleep(25); const now = h.engineCalls.length; const open = h.engineCalls.slice(calls0).some(c => c.ended === null); if (now !== n || open || firstState === null) { n = now; quietSince = Date.now() } }
    clearInterval(stamp)
    const calls = h.engineCalls.slice(calls0).map(c => ({ op: c.op ?? '?', start_ms: c.spawned - t0, wall_ms: c.ended ? c.ended - c.spawned : null }))
    const received = h.fromPage.findLast?.(x => x.type === message.type)
    return { what, to_host_ms: received ? received.at - t0 : null, to_first_state_ms: firstState ? firstState - t0 : null, engine_calls: calls.length, engine_ms_sum: calls.reduce((a, c) => a + (c.wall_ms ?? 0), 0), calls }
  }
  const repeat = async (what, make, opts) => {
    const runs = []
    for (let i = 0; i < reps; i++) runs.push(await measure(`${what} #${i + 1}${i === 0 ? ' (cold)' : ''}`, make(i), opts))
    const warm = runs.slice(1)
    results.push({ what, cold_ms: runs[0].to_first_state_ms, warm_median_ms: median(warm.map(r => r.to_first_state_ms)), engine_calls: runs[0].engine_calls, engine_ms_sum_median: median(runs.map(r => r.engine_ms_sum)), sample_calls: runs[0].calls, runs: runs.map(r => ({ first_state_ms: r.to_first_state_ms, to_host_ms: r.to_host_ms })) })
  }

  // conversations of different sizes: B has one mission, A has two
  for (const [label, id] of [['conversation with 1 mission (B)', w.convB], ['conversation with 2 missions (A)', w.convA]]) {
    await h.ev(`(() => { acquireVsCodeApi().postMessage({ type: 'historyResume', index: (state.history ?? []).findIndex(c => c.id === ${JSON.stringify(id)}) }); return true })()`)
    await h.waitFor(() => h.ev(`state.session?.id === ${JSON.stringify(id)}`), 'the conversation', 30000)
    await sleep(2000)
    await repeat(`option: lean toggle, ${label}`, i => ({ type: 'lean', on: i % 2 === 0 }))
    await repeat(`option: permission level (same level), ${label}`, () => ({ type: 'permissions', level: 'project' }))
  }
  // deleting conversations: the confirmation is the host's own modal, answered at once (a person's own time is not part of the latency)
  h.setAnswer('Remove')
  await repeat('delete a conversation from the history', () => ({ type: 'historyDelete', index: 0 }))
  h.setAnswer(undefined)
} catch (e) {
  results.push({ what: 'aborted', error: e.message })
} finally {
  try { await w?.close() } catch {}
  try { cleanupAll() } catch {}; try { releaseAll() } catch {}
}
const file = opt('json')
if (file) writeFileSync(file, JSON.stringify(results, null, 1))
for (const r of results) console.log(r.error ? `ERROR ${r.error}` : r.median_ms !== undefined ? `${r.what}: median ${r.median_ms} ms` : `${r.what}: cold ${r.cold_ms} ms, warm median ${r.warm_median_ms} ms, ${r.engine_calls} engine processes (${r.engine_ms_sum_median} ms of process time, median)`)
process.exit(0)
