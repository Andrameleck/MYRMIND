// Solo mode with a subscription: the chat is Claude Code or Codex itself (its tools, its settings, its session,
// resumed from one message to the next), not a model behind the dsh loop. No vscode dependency.
const { spawn } = require('child_process')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { pathToFileURL } = require('url')

const EFFORTS = { minimal: 'low', ultra: 'max' }
const HISTORY_MAX = 60000 // characters handed to an engine that did not see the start of the conversation

// What was said after message `from`, for an engine that has not seen it (another model or mode answered).
function history(messages, from) {
  const said = messages.slice(from).filter(m => (m.who === 'user' || m.who === 'orchestrator') && m.text?.trim())
    .map(m => `<${m.who === 'user' ? 'user' : 'assistant'}>\n${m.text}\n</${m.who === 'user' ? 'user' : 'assistant'}>`)
  if (!said.length) return ''
  return `<earlier_conversation>\nSaid earlier in this conversation, with another model. For context only.\n${said.join('\n').slice(-HISTORY_MAX)}\n</earlier_conversation>\n\n`
}

function claudeCommand() {
  if (process.env.MYRMIND_CLAUDE) return process.env.MYRMIND_CLAUDE // tests
  const bundled = path.join(profile(), 'node_modules', '@anthropic-ai', `claude-agent-sdk-${process.platform}-${process.arch}`, process.platform === 'win32' ? 'claude.exe' : 'claude')
  return fs.existsSync(bundled) ? bundled : 'claude'
}
function codexCommand() {
  if (process.env.MYRMIND_CODEX) return process.env.MYRMIND_CODEX // tests
  const bundled = path.join(profile(), 'node_modules', '@openai', 'codex', 'bin', 'codex.js')
  return fs.existsSync(bundled) ? bundled : 'codex'
}
const profile = () => path.join(process.env.DSH_HOME || path.join(os.homedir(), '.dsh'), 'profiles', 'agents-cli')

const userLine = text => `${JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text }] } })}\n`
const textOf = content => typeof content === 'string' ? content : (content ?? []).map(b => b.text ?? '').join('\n')
const inputOf = u => (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0)

const short = value => String(value ?? '').slice(0, 1200)

// Claude Code: how to start it, and what its events mean.
function claude(session, request, o, resume, account) {
  const env = { ...process.env, CLAUDE_CONFIG_DIR: account, CCO_TEAM_MEMBER: '1' }
  // The subscription login only, and nothing inherited from a Claude Code that started VS Code.
  for (const key of Object.keys(env)) if (/^ANTHROPIC_|^CLAUDE_CODE_|^CLAUDECODE$/.test(key)) delete env[key]
  const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
    '--model', o.model, '--effort', EFFORTS[o.effort] ?? o.effort, '--permission-mode', o.permission,
    // Its questions need a terminal: without one, it asks in its answer.
    '--disallowedTools', 'AskUserQuestion',
    ...(resume ? ['--resume', resume] : []),
    ...(o.append ? ['--append-system-prompt', o.append] : []),
    ...(o.writable.length ? ['--add-dir', ...o.writable] : [])]
  const counted = new Set()
  const tools = new Map() // message id → what it asked for, for the action log
  const event = (e, run) => {
    if (e.session_id) run.sessionId = e.session_id
    if (e.type === 'assistant') {
      const message = e.message ?? {}
      for (const block of message.content ?? []) {
        if (block.type === 'text' && block.text.trim() && !e.parent_tool_use_id) run.say(block.text)
        if (block.type === 'tool_use') {
          const name = block.name.toLowerCase()
          const i = block.input ?? {}
          const main = String(i.command ?? i.file_path ?? i.pattern ?? i.path ?? i.url ?? i.query ?? i.description ?? JSON.stringify(i))
          run.step(block.id, name, String(i.description ?? ''), main)
          tools.set(message.id, [...(tools.get(message.id) ?? []), { name, what: main.slice(0, 160) }])
        }
      }
      // One line of the action log per model call (its blocks arrive in several events).
      if (message.usage && message.id && !counted.has(message.id) && !e.parent_tool_use_id) {
        counted.add(message.id)
        tools.set(message.id, tools.get(message.id) ?? [])
        session.logAction(request, 'orchestrator', o.model, { at: Date.now(), in: inputOf(message.usage), cached: message.usage.cache_read_input_tokens ?? 0, out: message.usage.output_tokens ?? 0, tools: tools.get(message.id) })
      }
    } else if (e.type === 'user') {
      for (const block of Array.isArray(e.message?.content) ? e.message.content : []) {
        if (block.type === 'tool_result') run.stepEnd(block.tool_use_id, textOf(block.content), block.is_error === true)
      }
    } else if (e.type === 'result') {
      if (e.is_error) run.failure = String(e.result ?? 'error')
      const u = e.usage ?? {}
      run.count({ in: inputOf(u), cached: u.cache_read_input_tokens ?? 0, out: u.output_tokens ?? 0, calls: e.num_turns ?? 1 })
      run.child.stdin.end() // a comment already sent is still answered before the process ends
    }
  }
  return { name: 'Claude Code', command: claudeCommand(), args, env, event, first: userLine(o.text), more: userLine }
}

// Codex: one process per message; a comment sent while it works can not reach it.
function codex(session, request, o, resume, account) {
  const env = { ...process.env, CODEX_HOME: account }
  for (const key of Object.keys(env)) if (/^OPENAI_|^CODEX_API_KEY$/.test(key)) delete env[key]
  const permission = o.permission === 'never' ? ['-s', 'workspace-write', '-c', 'approval_policy="never"'] : [`--${o.permission}`]
  const args = ['exec', '--json', '--skip-git-repo-check', ...permission, '-m', o.model,
    '-c', `model_reasoning_effort="${o.effort}"`,
    ...(o.append ? ['-c', `developer_instructions=${JSON.stringify(o.append)}`] : []),
    ...o.writable.flatMap(d => ['--add-dir', d]),
    ...(resume ? ['resume', resume] : []),
    ...o.images.map(f => `--image=${f}`), '-']
  const done = new Set()
  const event = (e, run) => {
    if (e.type === 'thread.started') run.sessionId = e.thread_id
    const item = e.item
    if (item && /^item\./.test(e.type)) {
      const over = e.type === 'item.completed'
      if (item.type === 'agent_message') { if (over && item.text?.trim()) run.say(item.text); return }
      const kinds = {
        command_execution: ['shell', item.command, item.aggregated_output, item.exit_code !== 0 && item.exit_code !== undefined],
        file_change: ['edit', (item.changes ?? []).map(c => `${c.kind} ${c.path}`).join(', '), item.status, item.status === 'failed'],
        mcp_tool_call: [`${item.server}.${item.tool}`, JSON.stringify(item.arguments ?? {}), JSON.stringify(item.result ?? ''), item.status === 'failed'],
        web_search: ['search', item.query, '', false],
      }
      const kind = kinds[item.type]
      if (!kind) return
      const [name, main, output, failed] = kind
      if (!done.has(item.id)) { done.add(item.id); run.step(item.id, name, '', String(main ?? '')) }
      if (over) run.stepEnd(item.id, output, failed)
    } else if (e.type === 'turn.completed') {
      // Codex counts from the start of the session: what this message added is the difference.
      const u = e.usage ?? {}
      run.total = { in: u.input_tokens ?? 0, cached: u.cached_input_tokens ?? 0, out: u.output_tokens ?? 0 }
      const seen = (resume && session.state.native.total) || { in: 0, cached: 0, out: 0 }
      const used = { in: Math.max(0, run.total.in - seen.in), cached: Math.max(0, run.total.cached - seen.cached), out: Math.max(0, run.total.out - seen.out), calls: 1 }
      run.count(used)
      session.logAction(request, 'orchestrator', o.model, { at: Date.now(), ...used, tools: [] })
    } else if (e.type === 'turn.failed' || e.type === 'error') {
      run.failure = String(e.error?.message ?? e.message ?? 'error')
    }
  }
  return { name: 'Codex', command: codexCommand(), args, env, event, first: o.text, more: null }
}

/**
 * Runs one message. `text` is the message with its attachment note; `before` the number of messages that
 * preceded it. onLimit() is called instead of an answer when the account has no quota left.
 */
function start(session, request, options) {
  const { runtime = 'claude', configDir, before, activity, onLimit, fresh = false } = options
  const { state } = session
  const account = (configDir || path.join(os.homedir(), `.${runtime}`)).replace(/^~(?=[\\/]|$)/, os.homedir())
  const same = state.native?.configDir === account && (state.native.runtime ?? 'claude') === runtime
  const resume = !fresh && same ? state.native.sessionId : null
  const o = { writable: [], images: [], ...options, text: history(state.messages.slice(0, before), resume ? state.native.upTo ?? 0 : 0) + options.text }
  const engine = (runtime === 'codex' ? codex : claude)(session, request, o, resume, account)
  const [bin, first] = engine.command.endsWith('.js') ? [process.execPath, [engine.command]] : [engine.command, []]
  const child = spawn(bin, [...first, ...engine.args], { cwd: session.cwd, env: engine.env, detached: process.platform !== 'win32', windowsHide: true })
  session.child = child
  session.input = engine.more && (line => child.stdin.writable && child.stdin.write(engine.more(line)))
  session.steerFile = null

  let answered = false
  const run = {
    child, sessionId: null, failure: '',
    say: text => { answered = true; delete request.activity; state.messages.push({ who: 'orchestrator', text }) },
    step: (id, name, title, main) => {
      answered = true
      request.activity = activity(name)
      session.step('orchestrator', id, { name, title: title.slice(0, 120), input: main.slice(0, 600) })
    },
    stepEnd: (id, output, failed) => { delete request.activity; session.stepEnd(id, short(output), failed) },
    count: used => {
      const tokens = request.tokens ??= { in: 0, out: 0, cached: 0, calls: 0 }
      for (const key of ['in', 'out', 'cached', 'calls']) tokens[key] += used[key]
      state.tokens.in += used.in
      state.tokens.out += used.out
    },
  }
  let buffer = ''
  let errors = ''
  child.stdout.setEncoding('utf8').on('data', data => {
    const lines = (buffer + data).split('\n')
    buffer = lines.pop()
    for (const line of lines) { try { engine.event(JSON.parse(line), run) } catch {} }
    session.onChange()
  })
  child.stderr.setEncoding('utf8').on('data', d => { errors = (errors + d).slice(-2000) })

  let over = false
  const finish = async code => {
    if (over || session.child !== child) return
    over = true
    const failure = run.failure || code !== 0 ? String(run.failure || errors || `${engine.name} exited with ${code}`).trim() : ''
    if (failure && !answered && !child.stopped) {
      // The session is gone (cleaned up, or another computer): start a new one with the history.
      if (resume && /no conversation found|session.*not found|no rollout found|thread.*not found/i.test(failure)) {
        return start(session, request, { ...options, fresh: true })
      }
      const { isLimit } = await import(pathToFileURL(path.join(session.root, 'forum', 'limits.mjs')).href)
      if (isLimit(failure)) return onLimit(failure)
    }
    if (failure) state.messages.push({ who: 'error', text: child.stopped ? 'Stopped.' : `${engine.name} failed. ${failure.slice(-600)}` })
    if (run.sessionId) state.native = { runtime, configDir: account, sessionId: run.sessionId, upTo: state.messages.length, total: run.total }
    delete request.activity
    session.child = null
    session.input = null
    try { session.journal(request, session.loaded) } catch {}
    session.onChange()
  }
  child.on('error', e => { errors = e.message; finish(-1) })
  child.on('close', finish)
  child.stdin.on('error', () => {})
  if (engine.more) child.stdin.write(engine.first)
  else child.stdin.end(engine.first)
  session.onChange()
}

module.exports = { start, history }
