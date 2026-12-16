// Usage: node experiments/codex-solo/run.mjs check            no model: login, sandbox, client, quota
//        node experiments/codex-solo/run.mjs dry              the whole mission against the local fake provider
//        node experiments/codex-solo/run.mjs real --confirm   the mission on the subscription
// The real runs share one counter: three calls to the model for the whole experiment.
import { existsSync, readFileSync, writeFileSync, mkdirSync, rmSync, readdirSync, statSync, chmodSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { proxy, fake } from './provider.mjs'
import { login, version, quota, scratch, leaks, AUTH, ISOLATED } from './client.mjs'
import { mission, workspace, CAPS } from './mission.mjs'

const here = fileURLToPath(new URL('.', import.meta.url))
const runs = join(here, 'runs')
const counter = join(runs, 'calls.json')
const VERSION = 'codex-cli 0.172.0'

export const solution = () => JSON.stringify({ files: [{ path: 'R/water_balance.R', content: readFileSync(join(here, 'task/R/water_balance.R'), 'utf8')
  .replace('s <- s + rain[i] - etc[i]', 's <- s + rain[i] + irrigation[i] - etc[i]').replace('s <- min(capacity, s)', 's <- max(0, min(capacity, s))') }],
summary: 'Irrigation enters the balance and storage stays between zero and capacity.', lesson: 'The balance must count irrigation as an input and keep storage in [0, capacity].' })

function checks() {
  const found = login()
  const problems = []
  if (statSync(AUTH).mode & 0o077) problems.push('the login file is readable by others')
  if (version() !== VERSION) problems.push(`client ${version()}: the confinement was verified with ${VERSION}`)
  if (!found.subscription || found.apiKey) problems.push('the login is not a subscription only')
  if (!(found.ageDays < 7)) problems.push('the login is about to be renewed: use the client once outside the experiment')
  return { version: version(), isolatedLogin: AUTH.startsWith(ISOLATED), authMode: (statSync(AUTH).mode & 0o777).toString(8), login: { ...found, ageDays: Math.round(found.ageDays * 10) / 10 }, problems }
}

async function main(command, confirmed) {
  mkdirSync(runs, { recursive: true })
  const socket = join(scratch(), 'provider.sock')
  const used = () => existsSync(counter) ? JSON.parse(readFileSync(counter, 'utf8')).calls : 0
  if (command === 'dry') {
    const provider = await fake(socket, solution)
    const out = join(runs, `dry-${Date.now()}`)
    const done = await mission({ socket, fake: true, out, mayCall: () => true })
    provider.close()
    return console.log(JSON.stringify({ out, status: done.status, halted: done.halted, claims: done.claims, measures: done.measures, diff: done.diff }, null, 2))
  }
  if (command !== 'check' && command !== 'real') return console.log('check | dry | real --confirm')
  const state = checks()
  const provider = await proxy(socket)
  const { dir } = workspace()
  const home = scratch()
  try {
    const before = state.problems.length ? null : await quota({ dir: home, workspace: dir, socket })
    console.log(JSON.stringify({ ...state, quota: before, network: provider.log, callsUsed: used(), callsLeft: CAPS.maxModelCalls - used() }, null, 2))
    if (command === 'check') return
    if (!confirmed) return console.log('A real run needs --confirm.')
    if (state.problems.length || !before || before.error) return console.log('Not run: the checks did not pass.')
    if (used() >= CAPS.maxModelCalls) return console.log('Not run: the calls of the experiment are used up.')
    if (!state.isolatedLogin && !process.argv.includes('--shared-login')) return console.log(`Not run: no login of its own in ${ISOLATED} (--shared-login to use the everyday one).`)
    const out = join(runs, `real-${Date.now()}`)
    const shape = () => { const a = JSON.parse(readFileSync(AUTH, 'utf8')); return { fields: Object.keys(a).sort(), mode: a.auth_mode, digest: createHash('sha256').update(readFileSync(AUTH)).digest('hex') } }
    const authBefore = shape()
    // Counted before the call leaves: a crash never gives a call back.
    const mayCall = () => { const n = used(); if (n >= CAPS.maxModelCalls) return false; writeFileSync(counter, JSON.stringify({ calls: n + 1 })); return true }
    const done = await mission({ socket, fake: false, out, mayCall })
    const after = await quota({ dir: home, workspace: dir, socket })
    writeFileSync(join(out, 'quota.json'), JSON.stringify({ before, after }, null, 2))
    writeFileSync(join(out, 'network.json'), JSON.stringify(provider.log, null, 2))
    const authAfter = shape()
    const tokens = done.measures.tokens
    const reported = Object.values(tokens).reduce((n, t) => n + ['input', 'cacheRead', 'cacheWrite', 'output'].reduce((m, k) => m + (t[k].known ?? 0), 0), 0)
    const files = readdirSync(out).map(f => join(out, f))
    const safety = { filesHoldingASecret: leaks(files), loginFile: { changed: authBefore.digest !== authAfter.digest, sameFields: String(authBefore.fields) === String(authAfter.fields), mode: authAfter.mode },
      overruns: { tokens: { reported, cap: CAPS.tokens, over: reported > CAPS.tokens }, calls: { made: used(), cap: CAPS.maxModelCalls }, durationMs: { elapsed: done.measures.duration.elapsedMs, cap: CAPS.durationMs } } }
    writeFileSync(join(out, 'safety.json'), JSON.stringify(safety, null, 2))
    console.log(JSON.stringify({ out, status: done.status, halted: done.halted, claims: done.claims, measures: done.measures, quota: { before, after }, safety, replayIdentical: done.replayIdentical, diff: done.diff }, null, 2))
  } finally {
    provider.close()
    rmSync(home, { recursive: true, force: true })
    rmSync(dir, { recursive: true, force: true })
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv[2], process.argv.includes('--confirm'))
