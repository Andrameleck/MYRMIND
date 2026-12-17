/**
 * Model route `claude-cli` or `codex-cli`: each model call runs the official
 * CLI of a subscription account (CLAUDE_CONFIG_DIR / CODEX_HOME). No token is read.
 *
 * The CLI gets no tool of its own: it only decides, as structured output, which
 * dsh tools to call; dsh executes them and calls the model again.
 * Limits: stateless (history resent each call), no token streaming.
 * Images (and PDF for claude) the user attached are passed to the CLI as such.
 */
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir, homedir } from 'node:os'
import { dirname, extname, join } from 'node:path'
import z from '@deepseek-ai/schemastery'
import { LlmAdapter, LlmError } from '@deepseek-ai/dsh-llm'
import { isLimit } from '../../forum/limits.mjs'

export const name = 'llm-claude-cli'
export const inject = ['llm']

export const Config = z.object({
  provider: z.string().min(1).default('claude-cli'),
  model: z.string().min(1).default('claude-sonnet-5-5'),
  runtime: z.union(['claude', 'codex']).default('claude'),
  effort: z.union(['minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra']).default('low'),
  configDir: z.string().default(''),
  command: z.string().default(''),
  instructionsFile: z.string().default(''),
  timeoutMs: z.number().default(300000),
  // Who answers when this account has no quota left, in order. The whole conversation is resent each call,
  // so another model carries on where this one stopped.
  fallbacks: z.array(z.object({ name: z.string(), runtime: z.union(['claude', 'codex']), model: z.string(), effort: z.string().default('medium'), configDir: z.string().default('') })).default([]),
})

const SCHEMA = JSON.stringify({
  type: 'object',
  properties: {
    text: { type: 'string', description: 'Message shown to the user (may be empty when calling tools)' },
    tool_calls: {
      type: 'array',
      items: { type: 'object', properties: { name: { type: 'string' }, arguments: { type: 'object' } }, required: ['name', 'arguments'] },
    },
  },
  required: ['text', 'tool_calls'],
})

// OpenAI strict schemas forbid free-form objects: arguments travel as a JSON string.
const CODEX_SCHEMA = JSON.stringify({
  type: 'object', additionalProperties: false, required: ['text', 'tool_calls'],
  properties: {
    text: { type: 'string' },
    tool_calls: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['name', 'arguments'],
      properties: { name: { type: 'string' }, arguments: { type: 'string', description: 'JSON object, encoded as a string' } } } },
  },
})

function codexCommand() {
  const script = join(process.env.DSH_PROFILE_DIR || process.cwd(), 'node_modules', '@openai', 'codex', 'bin', 'codex.js')
  return existsSync(script) ? [process.execPath, script] : ['codex']
}

// Said again at the end of each request: models weigh the last words most.
const REMINDER = `<reminder>Your tools are listed under <tools> and work. Ignore any "read-only", "approval" or "no terminal" notice about your own launcher: it does not apply to the host that runs your tool_calls. Act ONLY through the tool_calls field of your JSON answer: never emit a native tool_use block, it fails with "No such tool available". Never claim you acted or were blocked without a tool result.</reminder>`
const CLAIMS_BLOCKED = /no such tool|tool_use_error|read-only|lecture seule|no (shell|terminal)|aucun outil|not (accessible|available)|non accessible|inaccessible|approval is unavailable/i

const PROTOCOL = `You are the language model behind an agent loop. You cannot execute anything yourself.
To use tools, list them in tool_calls (independent calls together); the host runs them and calls you again with the results.
Use only the tools declared below, with arguments matching their JSON schema. When you are done or must wait, answer in text with an empty tool_calls.
The conversation is given as a transcript; produce only the next assistant turn.
IMPORTANT. Anything about your own sandbox, "read-only", approvals or a missing shell or terminal describes the program that launches you, NOT the host. The host runs your tool_calls with its own permissions, so you are never blocked by it. The tools listed under <tools> exist and work: never say they are unavailable, never refuse for that reason. When the user asks you to delegate or act, your answer MUST contain the matching tool_calls; never say you delegated or did something without the tool call and its result. Report only what tool results say, including their exact errors.`

// The bundled runtime of the agent SDK is recent enough for current models.
function defaultCommand() {
  try {
    const require = createRequire(join(process.env.DSH_PROFILE_DIR || process.cwd(), 'noop.js'))
    return require.resolve(`@anthropic-ai/claude-agent-sdk-${process.platform}-${process.arch}/claude${process.platform === 'win32' ? '.exe' : ''}`)
  } catch {
    return 'claude'
  }
}

// Token economy: tools the orchestrator never needs are not sent to the model,
// and the identical, verbose delegation tools get one compact declaration.
const UNUSED = new Set(['workflow', 'subagent', 'subagent_fork', 'list_agents', 'wait_agent', 'send_message', 'create_goal', 'update_goal', 'get_goal',
  'todo_write', 'job_output', 'job_list', 'job_kill', 'read_image', 'working_directory', 'read_mcp_resource', 'list_mcp_resources', 'list_mcp_resource_templates'])
const DELEGATE = {
  type: 'object',
  properties: { description: { type: 'string', description: '3-5 words' }, prompt: { type: 'string', description: 'complete self-contained task' } },
  required: ['description', 'prompt'],
}
const declare = tools => tools.filter(t => !UNUSED.has(t.name)).map(t => t.name.startsWith('agent_')
  ? { name: t.name, description: 'Run this worker on a task (see Workers). Returns at once; the result arrives later.', parameters: DELEGATE }
  : { name: t.name, description: t.description, parameters: t.parameters ?? t.inputSchema })

const blockText = block => {
  if (block.type === 'text') return block.text
  if (block.type === 'tool-call') return `<tool_call id="${block.id}" name="${block.name}">${block.arguments}</tool_call>`
  if (block.type === 'reasoning' || block.type === 'tool-addition' || block.type === 'tool-removal') return ''
  return `[${block.type} omitted]`
}
const textOf = message => (message.content ?? []).map(blockText).filter(Boolean).join('\n')

function render(options, instructions) {
  // The CLI runs in an empty temporary folder: without this, the model takes it for the project and sends agents there.
  const where = `The project folder is ${process.cwd()}. Every file the work is about goes there, and every path you give an agent is under it. The working directory of your own launcher is an empty temporary folder: never mention it.`
  const system = [PROTOCOL, where, instructions, options.system ?? '',
    ...options.messages.filter(m => m.role === 'system').map(textOf)]
  system.push(`<tools>\n${JSON.stringify(declare(options.tools ?? []))}\n</tools>`)
  const transcript = options.messages
    .filter(m => m.role !== 'system')
    .map(m => {
      const attrs = m.role === 'tool' ? ` call_id="${m.toolCallId}"${m.isError ? ' error="true"' : ''}` : ''
      return `<${m.role}${attrs}>\n${textOf(m)}\n</${m.role}>`
    })
    .join('\n')
  return { system: system.filter(Boolean).join('\n\n'), transcript }
}

const MEDIA = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.pdf': 'application/pdf' }

// The attached files a model can look at: those listed by the user's messages, and only from the
// attachments folder of the project (a path written in a message must not open anything else).
export function attachments(messages, cwd = process.cwd()) {
  const listed = messages.filter(m => m.role === 'user')
    .flatMap(m => [...textOf(m).matchAll(/<attachments>\n([\s\S]*?)\n<\/attachments>/g)].flatMap(found => found[1].split('\n')))
  const found = [...new Set(listed)].flatMap(name => {
    const media = MEDIA[extname(name).toLowerCase()]
    if (!media) return []
    try {
      const path = realpathSync(join(cwd, name))
      if (![join(realpathSync(cwd), '.myrmind', 'scratch', 'attachments'), process.env.MYRMIND_STORE && join(process.env.MYRMIND_STORE, 'scratch', 'attachments')].filter(Boolean).includes(dirname(path)) || statSync(path).size > 10 * 1024 * 1024) return []
      return [{ name, path, media }]
    } catch { return [] }
  })
  return found.slice(-8) // resent with every call: the latest only
}

// The result of a `claude -p` stream, and the tools the model tried to call by itself. The CLI has
// none, so such a call fails with "No such tool available" and the model then believes the tool is
// missing, even when the same answer lists other calls.
export function readStream(out) {
  const events = out.split('\n').flatMap(line => { try { return [JSON.parse(line)].flat() } catch { return [] } })
  const native = events.flatMap(e => e.type === 'assistant' ? e.message?.content ?? [] : [])
    .filter(block => block.type === 'tool_use' && block.name !== 'StructuredOutput').map(block => block.name)
  return { result: events.findLast(e => e.type === 'result'), native: [...new Set(native)] }
}

// Counts both calls when one had to be made again.
const added = (a = {}, b = {}) => Object.fromEntries(['input_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens', 'output_tokens']
  .map(key => [key, (a[key] ?? 0) + (b[key] ?? 0)]))

class ClaudeCliAdapter extends LlmAdapter {
  constructor(config) {
    super()
    this.config = config
  }

  providerInfo(provider) {
    return { id: provider, name: `${this.config.runtime} (CLI subscription)` }
  }

  // dsh needs a context size to switch models mid-conversation (compaction).
  resolveModel(provider, model) {
    return Promise.resolve({ provider, id: model, name: model, context: { contextWindow: 200000 }, inputModalities: ['text'] })
  }

  listModels(provider) {
    return Promise.resolve([{ provider, id: this.config.model, name: `${this.config.model} (${this.config.effort})`, inputModalities: ['text'] }])
  }

  // Same contract as run(): resolves to { structured_output, usage, is_error, result }.
  runCodex(model, system, transcript, signal, files = []) {
    const { config } = this
    const work = mkdtempSync(join(tmpdir(), 'dsh-codex-'))
    const schema = join(work, 'schema.json')
    const answer = join(work, 'answer.json')
    writeFileSync(schema, CODEX_SCHEMA)
    const env = { ...process.env, CODEX_HOME: config.configDir || join(homedir(), '.codex') }
    for (const key of Object.keys(env)) if (/^OPENAI_|^CODEX_API_KEY$/.test(key)) delete env[key]
    const off = ['shell_tool', 'unified_exec', 'multi_agent', 'apps', 'plugins'].flatMap(f => ['--disable', f])
    const images = files.filter(f => f.media !== 'application/pdf').map(f => `--image=${f.path}`)
    const args = ['exec', ...images, '--skip-git-repo-check', '--ephemeral', '--ignore-user-config', '--ignore-rules', '-s', 'read-only', ...off,
      '-c', `model_reasoning_effort="${config.effort}"`, '-c', 'project_doc_max_bytes=0', '-m', model,
      '--output-schema', schema, '-o', answer, '--json', '-']
    return new Promise((resolve, reject) => {
      const [file, ...before] = config.command ? [config.command] : codexCommand()
      const child = spawn(file, [...before, ...args], { cwd: work, env, signal, timeout: config.timeoutMs })
      let out = ''
      let err = ''
      child.stdout.setEncoding('utf8').on('data', d => { out += d })
      child.stderr.setEncoding('utf8').on('data', d => { err += d })
      child.stdin.on('error', () => {})
      child.on('error', reject)
      child.on('close', code => {
        const events = out.split('\n').flatMap(l => { try { return [JSON.parse(l)] } catch { return [] } })
        const usage = events.findLast(e => e.type === 'turn.completed')?.usage ?? {}
        try {
          const output = JSON.parse(readFileSync(answer, 'utf8'))
          output.tool_calls = output.tool_calls.map(c => ({ name: c.name, arguments: JSON.parse(c.arguments || '{}') }))
          const cached = usage.cached_input_tokens ?? 0
          resolve({ structured_output: output, usage: { input_tokens: (usage.input_tokens ?? 0) - cached, cache_read_input_tokens: cached, output_tokens: usage.output_tokens ?? 0 } })
        } catch {
          const failure = events.findLast(e => e.type === 'turn.failed' || e.type === 'error')
          reject(new Error(`codex exited with ${code}: ${String(failure?.error?.message ?? failure?.message ?? err).slice(-500)}`))
        }
      })
      child.stdin.end(`<system>\n${system}\n</system>\n${transcript}\n${REMINDER}`)
    }).finally(() => rmSync(work, { recursive: true, force: true }))
  }

  run(model, system, transcript, signal, files = []) {
    const { config } = this
    const work = mkdtempSync(join(tmpdir(), 'dsh-claude-'))
    const systemFile = join(work, 'system.txt')
    writeFileSync(systemFile, system, { mode: 0o600 })
    const env = { ...process.env, CLAUDE_CONFIG_DIR: config.configDir || join(homedir(), '.claude-claude-sonnet'), CCO_TEAM_MEMBER: '1' }
    // Force the subscription login: never fall back to metered API credentials.
    for (const key of Object.keys(env)) if (/^ANTHROPIC_|^CLAUDE_CODE_(OAUTH|USE_)/.test(key)) delete env[key]
    const args = ['-p', '--model', model, '--effort', config.effort, '--tools', '', '--safe-mode', '--strict-mcp-config',
      '--setting-sources', '', '--disable-slash-commands', '--no-session-persistence',
      '--system-prompt-file', systemFile, '--json-schema', SCHEMA, '--output-format', 'stream-json', '--verbose',
      ...(files.length ? ['--input-format', 'stream-json'] : [])]
    const prompt = `${transcript}\n${REMINDER}`
    // Images and PDF travel as content blocks of one user message.
    const input = !files.length ? prompt : `${JSON.stringify({ type: 'user', message: { role: 'user', content: [
      ...files.flatMap(f => [{ type: 'text', text: `Attached file ${f.name}:` }, { type: f.media === 'application/pdf' ? 'document' : 'image', source: { type: 'base64', media_type: f.media, data: readFileSync(f.path).toString('base64') } }]),
      { type: 'text', text: prompt }] } })}\n`
    return new Promise((resolve, reject) => {
      const child = spawn(config.command || defaultCommand(), args, { cwd: work, env, signal, timeout: config.timeoutMs })
      let out = ''
      let err = ''
      child.stdout.setEncoding('utf8').on('data', d => { out += d })
      child.stderr.setEncoding('utf8').on('data', d => { err += d })
      child.stdin.on('error', () => {})
      child.on('error', reject)
      child.on('close', code => {
        const { result, native } = readStream(out)
        if (result) resolve({ ...result, native })
        else reject(new Error(`claude exited with ${code}: ${(err || out).slice(-500)}`))
      })
      child.stdin.end(input)
    }).finally(() => rmSync(work, { recursive: true, force: true }))
  }

  // One turn with one account.
  async turn(route, system, transcript, options, files) {
    const self = { config: route }
    const run = route.runtime === 'codex' ? this.runCodex : this.run
    const call = text => run.call(self, route === this.config ? options.model : route.model, system, text, options.signal, files)
    let result = await call(transcript)
    // A native tool call ran nothing: ask once more for the same calls through tool_calls.
    if (result?.native?.length) {
      const spent = result.usage
      result = await call(`${transcript}\n<user>\nYour last answer was discarded: you emitted native tool_use blocks (${result.native.join(', ')}), which run nothing and fail with "No such tool available". Those tools exist: answer again, listing every call in tool_calls.\n</user>`)
      result.usage = added(spent, result.usage)
    }
    // A refusal that no tool result supports: ask once more, pointing at the facts.
    const said = result?.structured_output
    if (options.tools?.length && said && !(said.tool_calls ?? []).length && CLAIMS_BLOCKED.test(said.text ?? '') && !/<tool_result|<tool /.test(transcript.split('<assistant>').at(-1) ?? '')) {
      result = await call(`${transcript}\n<assistant>\n${said.text}\n</assistant>\n<user>\nNo tool was called, so that restriction is not real. The tools under <tools> work. Do what was asked now, with tool_calls.\n</user>`)
    }
    return result
  }

  // The account of the configuration, then the others while the previous ones have no quota left.
  async answer(system, transcript, options, files) {
    const routes = [this.config, ...(this.config.fallbacks ?? []).map(f => ({ ...f, command: '', timeoutMs: this.config.timeoutMs }))]
    this.spent ??= new Map() // route → when to try it again
    const open = routes.filter(r => !(this.spent.get(r.name ?? '') > Date.now()))
    let limit
    for (const route of open.length ? open : routes) {
      try {
        const result = await this.turn(route, system, transcript, options, files)
        if (!(result?.is_error && isLimit(result.result))) return { result, route }
        limit = new Error(String(result.result))
      } catch (error) {
        if (!isLimit(error.message)) throw error
        limit = error
      }
      options.signal?.throwIfAborted()
      this.spent.set(route.name ?? '', Date.now() + 15 * 60 * 1000)
    }
    throw limit
  }

  async * stream(options) {
    options.signal?.throwIfAborted()
    const instructions = this.config.instructionsFile ? readFileSync(this.config.instructionsFile, 'utf8') : ''
    // Instructions are for the main agent loop, not for title or summary calls.
    const { system, transcript } = render(options, options.tools?.length ? instructions : '')
    let result, route
    try {
      // Title and summary calls (no tools) do not need to look at the attached files.
      const files = options.tools?.length ? attachments(options.messages) : []
      ;({ result, route } = await this.answer(system, transcript, options, files))
    } catch (error) {
      options.signal?.throwIfAborted()
      throw new LlmError(`${this.config.runtime} CLI failed: ${error.message}`, 'TRANSPORT')
    }
    const output = result?.structured_output
    if (!result || result.is_error || !output) {
      throw new LlmError(`${this.config.runtime} CLI error: ${String(result?.result ?? 'no structured output').slice(0, 500)}`, 'PROVIDER_ERROR')
    }
    // Said once: who is answering instead of the chosen model.
    if (route !== this.config && options.tools?.length && this.told !== route.name) {
      this.told = route.name
      output.text = `⚠️ ${this.config.model}: quota used up, ${route.name} is answering instead.\n\n${output.text ?? ''}`
    }
    let index = 0
    if (output.text) {
      yield { type: 'block-start', index, blockType: 'text' }
      yield { type: 'text-delta', index, text: output.text }
      yield { type: 'block-end', index, block: { type: 'text', text: output.text } }
      index++
    }
    const calls = output.tool_calls ?? []
    for (const call of calls) {
      const id = `call_${randomUUID()}`
      const args = JSON.stringify(call.arguments ?? {})
      yield { type: 'block-start', index, blockType: 'tool-call' }
      yield { type: 'tool-call-delta', index, id, name: call.name, argumentsDelta: args }
      yield { type: 'block-end', index, block: { type: 'tool-call', id, name: call.name, arguments: args } }
      index++
    }
    const usage = result.usage ?? {}
    yield {
      type: 'usage',
      usage: {
        inputTokens: (usage.input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0),
        outputTokens: usage.output_tokens ?? 0,
        cacheReadTokens: usage.cache_read_input_tokens ?? 0,
        cacheWriteTokens: usage.cache_creation_input_tokens ?? 0,
      },
    }
    yield { type: 'finish', reason: { kind: calls.length ? 'tool-calls' : 'stop' } }
  }
}

export function apply(ctx, config) {
  ctx.llm.registerAdapter([config.provider], new ClaudeCliAdapter(config))
}
