// Solo mode, against fake CLIs: the session is resumed, what another engine said is handed over,
// and a lost session starts again. No account and no network.
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const require = createRequire(import.meta.url)
const root = resolve(import.meta.dirname, '..', '..')
const solo = require(join(root, 'vscode', 'solo.js'))
const work = mkdtempSync(join(tmpdir(), 'solo-'))
const fake = join(work, 'claude.js')
writeFileSync(fake, `
const fs = require('fs')
const args = process.argv.slice(2)
let input = ''
process.stdin.on('data', d => { input += d; const line = input.split('\\n')[0]; if (!input.includes('\\n') || process.sent_) return; process.sent_ = true
  const text = JSON.parse(line).message.content[0].text
  fs.appendFileSync(${JSON.stringify(join(work, 'calls'))}, JSON.stringify({ args, text }) + '\\n')
  const say = e => process.stdout.write(JSON.stringify({ session_id: 's1', ...e }) + '\\n')
  if (args.includes('--resume') && text.includes('LOST')) { say({ type: 'result', is_error: true, result: 'No conversation found with session ID' }); return }
  if (text.includes('LIMIT')) { say({ type: 'result', is_error: true, result: "You've hit your limit · resets 5pm" }); return }
  say({ type: 'assistant', message: { id: 'm1', usage: { input_tokens: 10, output_tokens: 2 }, content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'ls' } }] } })
  say({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'a.txt' }] } })
  say({ type: 'assistant', message: { id: 'm2', usage: { input_tokens: 20, output_tokens: 3 }, content: [{ type: 'text', text: 'done' }] } })
  say({ type: 'result', result: 'done', num_turns: 2, usage: { input_tokens: 30, output_tokens: 5 } })
})
`)
process.env.MYRMIND_CLAUDE = fake
const { Session } = require(join(root, 'vscode', 'session.js'))
let done
const session = new Session(root, work, undefined, () => { if (!session.busy) done?.() })
let limit
const turn = text => new Promise(end => {
  done = end
  const before = session.state.messages.length
  const request = { title: text, at: Date.now(), mode: 'agent', agents: [], threads: [] }
  session.state.requests.push(request)
  session.state.messages.push({ who: 'user', text })
  solo.start(session, request, { model: 'm', effort: 'low', configDir: work, permission: 'acceptEdits', writable: [], append: '', text, before, activity: () => 'x', onLimit: m => { limit = m; session.child = null; end() } })
})
const calls = () => readFileSync(join(work, 'calls'), 'utf8').trim().split('\n').map(JSON.parse)
const check = (ok, what) => { if (!ok) { console.error('FAIL', what); process.exit(1) } }

await turn('first')
check(!calls()[0].args.includes('--resume'), 'first message opens a session')
check(session.state.messages.some(m => m.who === 'orchestrator' && m.text === 'done'), 'answer shown')
check(session.state.messages.some(m => m.who === 'tool' && m.output === 'a.txt'), 'tool step shown')
check(session.state.requests[0].tokens.in === 30, 'tokens counted')
session.state.messages.push({ who: 'user', text: 'asked elsewhere' }, { who: 'orchestrator', text: 'answered elsewhere' })
await turn('second')
check(calls()[1].args.includes('s1'), 'session resumed')
check(calls()[1].text.includes('answered elsewhere') && !calls()[1].text.includes('first'), 'only the unseen part is handed over')
await turn('LOST')
check(calls().length === 4 && !calls()[3].args.includes('--resume') && calls()[3].text.includes('first'), 'lost session starts again with the history')
await turn('LIMIT')
check(/limit/.test(limit), 'quota limit handed back')
// Codex: its own session, told what Claude answered, then resumed.
const fakeCodex = join(work, 'codex.js')
writeFileSync(fakeCodex, `
const fs = require('fs')
let input = ''
process.stdin.on('data', d => { input += d }).on('end', () => {
  fs.appendFileSync(${JSON.stringify(join(work, 'codex-calls'))}, JSON.stringify({ args: process.argv.slice(2), text: input }) + '\\n')
  const say = e => process.stdout.write(JSON.stringify(e) + '\\n')
  say({ type: 'thread.started', thread_id: 'c1' })
  say({ type: 'item.completed', item: { id: 'i1', type: 'command_execution', command: 'ls', aggregated_output: 'a.txt', exit_code: 0 } })
  say({ type: 'item.completed', item: { id: 'i2', type: 'agent_message', text: 'codex done' } })
  say({ type: 'turn.completed', usage: process.argv.includes('resume') ? { input_tokens: 100, cached_input_tokens: 80, output_tokens: 9 } : { input_tokens: 40, cached_input_tokens: 30, output_tokens: 4 } })
})
`)
process.env.MYRMIND_CODEX = fakeCodex
const ask = text => new Promise(end => {
  done = end
  const before = session.state.messages.length
  const request = { title: text, at: Date.now(), mode: 'agent', agents: [], threads: [] }
  session.state.requests.push(request)
  session.state.messages.push({ who: 'user', text })
  solo.start(session, request, { runtime: 'codex', model: 'm', effort: 'low', configDir: work, permission: 'never', writable: [], append: 'WIKI', text, before, activity: () => 'x', onLimit: () => end() })
})
await ask('third')
await ask('fourth')
const codex = readFileSync(join(work, 'codex-calls'), 'utf8').trim().split('\n').map(JSON.parse)
check(!codex[0].args.includes('resume') && codex[0].text.includes('first'), 'codex starts with the history')
check(codex[0].args.includes('developer_instructions="WIKI"') && codex[0].args.includes('approval_policy="never"'), 'codex instructions and permissions')
check(codex[1].args.join(' ').includes('resume c1') && codex[1].text === 'fourth', 'codex session resumed')
check(session.state.messages.some(m => m.text === 'codex done') && session.state.requests.at(-1).tokens.cached === 50 && session.state.requests.at(-1).tokens.in === 60, 'codex answer, and tokens of this message only')
console.log('PASS solo')
