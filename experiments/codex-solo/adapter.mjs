// The experimental adapter. A call to a model goes to the confined client; a deterministic action runs in the test
// sandbox. MYRMIND itself writes the files the model proposes, and only inside the write set of the task.
import { lstatSync, readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs'
import { join, posix } from 'node:path'
import { snapshot, changes } from '../../core/perimeter.mjs'
import { MODEL_KINDS } from '../../core/state.mjs'
import { ask, scratch } from './client.mjs'
import { run, testsArgs } from './sandbox.mjs'

export const SCHEMA = { type: 'object', additionalProperties: false, required: ['files', 'summary', 'lesson'], properties: {
  files: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['path', 'content'], properties: { path: { type: 'string' }, content: { type: 'string' } } } },
  summary: { type: 'string' }, lesson: { type: 'string' } } }

/** Why this file may not be written, or null. */
export function refused(workspace, path, writeSet) {
  if (path !== posix.normalize(path) || path.startsWith('/') || path.startsWith('..') || path.split('/').includes('.git')) return 'not a plain path of the workspace'
  if (!writeSet.some(w => w.endsWith('/') ? path.startsWith(w) : path === w)) return 'outside the write set'
  let at = workspace
  for (const part of path.split('/')) {
    at = join(at, part)
    try { if (lstatSync(at).isSymbolicLink()) return 'through a link' } catch { break }
  }
  return null
}

export function prompt(call, files, failure) {
  return [call.prompt, 'You have no tool. Do not ask questions. Answer with the required JSON only.',
    `Give, in "files", the complete new content of every file you change. You may only change: ${call.writeSet.join(', ')}.`,
    '"summary": what you changed, in one or two sentences. "lesson": one reusable fact about this project learnt here.',
    failure ? `The previous attempt failed the tests:\n${failure}` : '',
    ...files.map(f => `--- ${f.path}\n${f.content}`)].filter(Boolean).join('\n\n')
}

/** @param {{workspace: string, socket: string, fake?: boolean, test: string[], mayCall: () => boolean, record: (name: string, value: any) => void, timeoutMs?: number}} options */
export function createCodexAdapter({ workspace, socket, fake = false, test, mayCall, record, timeoutMs = 300000 }) {
  const running = new Map()
  const finished = []
  const ended = new Set()
  const written = new Map()
  let failure = ''
  let wake = () => {}
  const state = { halted: null }

  async function check(call) {
    const started = Date.now()
    const done = await run(testsArgs(workspace, test), { timeoutMs: 60000, onStart: kill => running.set(call.activation, kill) })
    const output = `${done.stdout}${done.stderr}`.slice(-4000)
    // The code under test runs in the same process as the tests and could end it early: the last line must be there too.
    // A deliberate forgery of that line stays possible: the change is also read by a person.
    const pass = done.code === 0 && !done.timedOut && done.stdout.trimEnd().endsWith('all tests passed')
    failure = pass ? '' : output
    record(`${call.activation}-tests.txt`, output)
    return { status: 'ok', usage: { durationMs: Date.now() - started, source: 'measured' }, output: { verdict: pass ? 'pass' : 'fail', evidence: [`tests:${call.activation} exit ${done.code}`] } }
  }

  async function model(call) {
    if (!mayCall()) { state.halted = 'the call limit of the experiment is reached'; return { status: 'limit', usage: null } }
    const files = [...snapshot(workspace).keys()].sort().map(path => ({ path, content: readFileSync(join(workspace, path), 'utf8') }))
    const text = prompt(call, files, failure)
    const dir = scratch()
    try {
      const got = await ask({ dir, workspace, socket, fake, prompt: text, schema: SCHEMA, timeoutMs, onStart: kill => running.set(call.activation, kill) })
      record(`${call.activation}-prompt.txt`, text)
      record(`${call.activation}-events.jsonl`, got.stdout)
      record(`${call.activation}-client.jsonl`, got.session.map(e => JSON.stringify(e)).join('\n'))
      record(`${call.activation}-stderr.txt`, got.stderr.slice(-20000))
      const u = got.usage
      // Cached input is part of the input the provider reports, reasoning part of the output: each token once.
      const usage = { durationMs: got.durationMs, source: 'measured', promptChars: text.length,
        ...(u ? { input: u.input_tokens - u.cached_input_tokens - (u.cache_write_input_tokens ?? 0), cacheRead: u.cached_input_tokens, cacheWrite: u.cache_write_input_tokens ?? 0,
          output: u.output_tokens, reasoning: u.reasoning_output_tokens } : {}),
        ...(got.requests === null ? {} : { providerRequests: got.requests }), ...(got.instructionsChars === null ? {} : { providerInstructionsChars: got.instructionsChars }) }
      let answer = null
      try { answer = JSON.parse(got.text) } catch {}
      if (got.timedOut || got.code !== 0 || !answer) {
        state.halted = got.timedOut ? 'the client passed its deadline' : got.code !== 0 ? `the client failed (exit ${got.code})` : 'the answer is not in the required shape'
        return { status: got.timedOut ? 'timeout' : 'error', usage: u ? usage : null }
      }
      const bad = answer.files.map(f => [f.path, refused(workspace, f.path, call.writeSet)]).filter(([, why]) => why)
      if (bad.length) {
        state.halted = `refused to write: ${bad.map(([p, why]) => `${p} (${why})`).join(', ')}`
        return { status: 'error', usage }
      }
      const before = snapshot(workspace)
      for (const f of answer.files) { mkdirSync(join(workspace, posix.dirname(f.path)), { recursive: true }); writeFileSync(join(workspace, f.path), f.content) }
      written.set(call.activation, changes(before, snapshot(workspace)))
      const after = snapshot(workspace)
      return { status: 'ok', usage, output: { artifact: `workspace:${[...after].map(([p, h]) => `${p}=${h.slice(0, 12)}`).join(',')}`, fingerprint: JSON.stringify([...after]),
        text: answer.summary, claims: answer.lesson ? [{ kind: 'method', scope: 'mission', text: answer.lesson.slice(0, 600) }] : [], discovered: [] } }
    } finally { rmSync(dir, { recursive: true, force: true }) }
  }

  return {
    state,
    capabilities: () => ({ shell: false, toolList: true, writeConfinement: 'workspace', readConfinement: true, resume: false }),
    observe: activation => written.get(activation) ?? { created: [], modified: [], deleted: [], moved: [] },
    start(call) {
      if (running.has(call.activation) || ended.has(call.activation)) throw new Error(`already started: ${call.activation}`)
      running.set(call.activation, () => {})
      const deterministic = !MODEL_KINDS.includes(call.kind ?? 'cognitive')
      if (deterministic && call.action !== 'verify') throw new Error(`no deterministic action: ${call.action}`)
      ;(deterministic ? check(call) : model(call))
        .catch(e => { state.halted = String(e.message ?? e); return { status: 'error', usage: null } })
        .then(done => { running.delete(call.activation); ended.add(call.activation); finished.push({ activation: call.activation, ...done }); wake() })
    },
    async next(until) {
      if (!finished.length) await new Promise(resolve => {
        const timer = setTimeout(resolve, Math.max(0, until - Date.now()))
        wake = () => { clearTimeout(timer); resolve(undefined) }
      })
      return finished.shift() ?? null
    },
    probe: activation => running.has(activation) ? 'running' : ended.has(activation) ? 'ended' : 'unknown',
    cancel: activation => running.get(activation)?.(),
  }
}
