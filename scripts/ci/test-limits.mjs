// Quota exhaustion: what counts as a limit, who takes over, and the orchestrator changing account mid-turn.
//   node scripts/ci/test-limits.mjs
import assert from 'node:assert'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { limitError, replacements } from '../../forum/limits.mjs'

const line = o => JSON.stringify(o)
assert(limitError(line({ type: 'turn.failed', error: { message: 'You’ve hit your usage limit. Try again at 2:58 PM.' } })))
assert(limitError(line({ type: 'result', is_error: true, result: "You've hit your session limit · resets 3pm" })))
assert(limitError(line({ method: 'turn/completed', params: { turn: { status: 'failed', error: { message: 'Rate limit reached' } } } })))
// An agent that reads or writes about limits is not out of quota.
assert(!limitError(line({ type: 'result', is_error: false, result: 'The usage limit is documented.' })))
assert(!limitError(line({ type: 'user', message: { content: [{ type: 'tool_result', content: 'rate limit' }] } })))
assert(!limitError('not json: usage limit'))

const workers = [{ id: 'opus', provider: 'claude', type: 'claude', t: 3 }, { id: 'sonnet', provider: 'claude', type: 'claude', t: 2 },
  { id: 'paid', provider: 'api', type: 'openai', cost: 'high', t: 3 }, { id: 'sol', provider: 'codex', type: 'codex', t: 3 }, { id: 'local', provider: 'ollama', type: 'openai', cost: 'free', t: 1 }]
const tier = a => a.t
assert.deepEqual(replacements(workers, 'opus', new Set(), tier).map(a => a.id), ['sol', 'paid', 'local'])
assert.deepEqual(replacements(workers, 'opus', new Set(['codex']), tier).map(a => a.id), ['paid', 'local'])

// The adapter: the Claude account is out of quota, the Codex one answers the same call. Both CLI are fakes,
// and the two packages of dsh the plugin imports are replaced by stubs.
if (process.platform !== 'win32') {
  const work = mkdtempSync(join(tmpdir(), 'limits-'))
  const source = readFileSync(new URL('../../plugins/dsh-llm-claude-cli/index.js', import.meta.url), 'utf8')
    .replace(/^import z from .*$/m, 'const z = new Proxy(function () {}, { get: () => z, apply: () => z })')
    .replace(/^import \{ LlmAdapter, LlmError \} .*$/m, 'class LlmAdapter {}; class LlmError extends Error {}')
    .replace("'../../forum/limits.mjs'", `'${new URL('../../forum/limits.mjs', import.meta.url)}'`)
    .replace('class ClaudeCliAdapter', 'export class ClaudeCliAdapter')
  writeFileSync(join(work, 'adapter.mjs'), source)
  const claude = join(work, 'claude')
  writeFileSync(claude, `#!/usr/bin/env node\nprocess.stdin.resume().on('end', () => console.log(JSON.stringify({ type: 'result', is_error: true, result: "You've hit your session limit · resets 3pm" })))\n`)
  chmodSync(claude, 0o755)
  const bin = join(work, 'node_modules', '@openai', 'codex', 'bin')
  mkdirSync(bin, { recursive: true })
  writeFileSync(join(bin, 'codex.js'), `const fs = require('fs'); process.stdin.resume().on('end', () => fs.writeFileSync(process.argv[process.argv.indexOf('-o') + 1], JSON.stringify({ text: 'carried on', tool_calls: [] })))\n`)
  process.env.DSH_PROFILE_DIR = work
  const { ClaudeCliAdapter } = await import(pathToFileURL(join(work, 'adapter.mjs')))
  const config = { runtime: 'claude', model: 'claude-x', effort: 'low', command: claude, timeoutMs: 20000 }
  const ask = async adapter => { const events = []; for await (const e of adapter.stream({ model: 'claude-x', messages: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }], tools: [{ name: 'read' }] })) events.push(e); return events.find(e => e.type === 'text-delta').text }
  const adapter = new ClaudeCliAdapter({ ...config, fallbacks: [{ name: 'sol', runtime: 'codex', model: 'gpt-x', effort: 'low', configDir: work }] })
  assert.match(await ask(adapter), /quota used up, sol is answering[\s\S]*carried on/)
  assert.equal(await ask(adapter), 'carried on') // said once
  await assert.rejects(ask(new ClaudeCliAdapter({ ...config, fallbacks: [] })), /session limit/)
}
console.log('PASS')
