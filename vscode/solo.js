// Solo mode with a Claude subscription: the chat is Claude Code itself (its tools, its settings, its session,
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

function command() {
  if (process.env.MYRMIND_CLAUDE) return process.env.MYRMIND_CLAUDE // tests
  const profile = path.join(process.env.DSH_HOME || path.join(os.homedir(), '.dsh'), 'profiles', 'agents-cli')
  const bundled = path.join(profile, 'node_modules', '@anthropic-ai', `claude-agent-sdk-${process.platform}-${process.arch}`, process.platform === 'win32' ? 'claude.exe' : 'claude')
  return fs.existsSync(bundled) ? bundled : 'claude'
}

const userLine = text => `${JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text }] } })}\n`
const textOf = content => typeof content === 'string' ? content : (content ?? []).map(b => b.text ?? '').join('\n')
const inputOf = u => (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0)

/**
 * Runs one message. `text` is the message with its attachment note; `before` the number of messages that
 * preceded it. onLimit() is called instead of an answer when the account has no quota left.
 */
function start(session, request, { model, effort, configDir, permissionMode, writable, append, text, before, activity, onLimit, fresh = false }) {
  const { state } = session
  const account = (configDir || path.join(os.homedir(), '.claude')).replace(/^~(?=[\\/]|$)/, os.homedir())
  const resume = !fresh && state.native?.configDir === account ? state.native.sessionId : null
  const input = history(state.messages.slice(0, before), resume ? state.native.upTo ?? 0 : 0) + text
  const env = { ...process.env, CLAUDE_CONFIG_DIR: account, CCO_TEAM_MEMBER: '1' }
  // The subscription login only, and nothing inherited from a Claude Code that started VS Code.
  for (const key of Object.keys(env)) if (/^ANTHROPIC_|^CLAUDE_CODE_|^CLAUDECODE$/.test(key)) delete env[key]
  const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
    '--model', model, '--effort', EFFORTS[effort] ?? effort, '--permission-mode', permissionMode,
    // Its questions need a terminal: without one, it asks in its answer.
    '--disallowedTools', 'AskUserQuestion',
    ...(resume ? ['--resume', resume] : []),
    ...(append ? ['--append-system-prompt', append] : []),
    ...(writable.length ? ['--add-dir', ...writable] : [])]
  const file = command()
  const [bin, first] = file.endsWith('.js') ? [process.execPath, [file]] : [file, []]
  const child = spawn(bin, [...first, ...args], { cwd: session.cwd, env, detached: process.platform !== 'win32', windowsHide: true })
  session.child = child
  session.input = line => child.stdin.writable && child.stdin.write(userLine(line))

  let buffer = ''
  let errors = ''
  let result, sessionId
  let answered = false
  const counted = new Set()
  const tools = new Map() // message id → what it asked for, for the action log
  const event = e => {
    if (e.session_id) sessionId = e.session_id
    if (e.type === 'assistant') {
      const message = e.message ?? {}
      for (const block of message.content ?? []) {
        if (block.type === 'text' && block.text.trim() && !e.parent_tool_use_id) {
          answered = true
          delete request.activity
          state.messages.push({ who: 'orchestrator', text: block.text })
        }
        if (block.type === 'tool_use') {
          answered = true
          const name = block.name.toLowerCase()
          const i = block.input ?? {}
          const main = String(i.command ?? i.file_path ?? i.pattern ?? i.path ?? i.url ?? i.query ?? i.description ?? JSON.stringify(i))
          request.activity = activity(name)
          session.step('orchestrator', block.id, { name, title: String(i.description ?? '').slice(0, 120), input: main.slice(0, 600) })
          tools.set(message.id, [...(tools.get(message.id) ?? []), { name, what: main.slice(0, 160) }])
        }
      }
      // One line of the action log per model call (its blocks arrive in several events).
      if (message.usage && message.id && !counted.has(message.id) && !e.parent_tool_use_id) {
        counted.add(message.id)
        tools.set(message.id, tools.get(message.id) ?? [])
        session.logAction(request, 'orchestrator', model, { at: Date.now(), in: inputOf(message.usage), cached: message.usage.cache_read_input_tokens ?? 0, out: message.usage.output_tokens ?? 0, tools: tools.get(message.id) })
      }
    } else if (e.type === 'user') {
      for (const block of Array.isArray(e.message?.content) ? e.message.content : []) {
        if (block.type !== 'tool_result') continue
        delete request.activity
        session.stepEnd(block.tool_use_id, textOf(block.content).slice(0, 1200), block.is_error === true)
      }
    } else if (e.type === 'result') {
      result = e
      const u = e.usage ?? {}
      const tokens = request.tokens ??= { in: 0, out: 0, cached: 0, calls: 0 }
      tokens.in += inputOf(u)
      tokens.out += u.output_tokens ?? 0
      tokens.cached += u.cache_read_input_tokens ?? 0
      tokens.calls += e.num_turns ?? 1
      state.tokens.in += inputOf(u)
      state.tokens.out += u.output_tokens ?? 0
      child.stdin.end() // a comment already sent is still answered before the process ends
    }
  }
  child.stdout.setEncoding('utf8').on('data', data => {
    const lines = (buffer + data).split('\n')
    buffer = lines.pop()
    for (const line of lines) { try { event(JSON.parse(line)) } catch {} }
    session.onChange()
  })
  child.stderr.setEncoding('utf8').on('data', d => { errors = (errors + d).slice(-2000) })

  let over = false
  const finish = async code => {
    if (over || session.child !== child) return
    over = true
    const failure = result?.is_error || code !== 0 ? String(result?.result || errors || `claude exited with ${code}`).trim() : ''
    if (failure && !answered && !child.stopped) {
      // The session is gone (cleaned up, or another computer): start a new one with the history.
      if (resume && /no conversation found|session.*not found/i.test(failure)) {
        return start(session, request, { model, effort, configDir, permissionMode, writable, append, text, before, activity, onLimit, fresh: true })
      }
      const { isLimit } = await import(pathToFileURL(path.join(session.root, 'forum', 'limits.mjs')).href)
      if (isLimit(failure)) return onLimit(failure)
    }
    if (failure) state.messages.push({ who: 'error', text: child.stopped ? 'Stopped.' : `Claude Code failed. ${failure.slice(-600)}` })
    if (sessionId) state.native = { configDir: account, sessionId, upTo: state.messages.length }
    delete request.activity
    session.child = null
    session.input = null
    try { session.journal(request, session.loaded) } catch {}
    session.onChange()
  }
  child.on('error', e => { errors = e.message; finish(-1) })
  child.on('close', finish)
  child.stdin.on('error', () => {})
  child.stdin.write(userLine(input))
  session.onChange()
}

module.exports = { start, history }
