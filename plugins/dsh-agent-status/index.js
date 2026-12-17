// Appends subagent start/end and token usage events to $HARNESS_EVENTS (JSON lines) for the UI.
import { actions } from './diag.js'
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { createRequire } from 'node:module'
import { identify, meter } from './meter.js'
import { limitError, replacements } from '../../forum/limits.mjs'
import { ended, reader as steps, started } from './steps.js'

export const name = 'agent-status'
// Token economy: Claude Code sends every tool description at each step. Workers
// only get these (about 20,000 tokens less per step); MCP tools are unaffected.
const CLAUDE_TOOLS = 'Read,Edit,Write,Bash,Glob,Grep,Skill,WebFetch,WebSearch'
export const inject = ['subagents', 'subprocess', 'llm']

// Token economy for an API orchestrator: there are up to three delegation tools per model, all alike, each with a
// long description. Send them short (the subscription adapter does the same).
const SHORT = 'Run this worker on a task (see Workers). Returns at once; the result arrives later.'
const DELEGATE = {
  type: 'object',
  properties: { description: { type: 'string', description: '3-5 words' }, prompt: { type: 'string', description: 'complete self-contained task' } },
  required: ['description', 'prompt'],
}
const long = tool => tool.name.startsWith('agent_') && tool.description !== SHORT

// "Minimal code" (settings): the Ponytail rules (dsh/lean.md), given to every agent that writes code.
const LEAN_TITLE = '# Ponytail, lazy senior dev mode'
// HARNESS_ROOT, not import.meta.url: this plugin is loaded through a link in the dsh profile.
const leanRules = () => {
  try {
    const root = process.env.HARNESS_ROOT
    const config = JSON.parse(readFileSync(`${root}/config/providers.json`, 'utf8'))
    return config.orchestrator?.lean === true ? readFileSync(`${root}/dsh/lean.md`, 'utf8') : ''
  } catch {
    return ''
  }
}
// A model that dsh runs itself writes code when it has editing tools; a director delegates and has agent_ tools.
const writes = options => options.tools?.some(t => /^(edit|write|bash)$/.test(t.name)) && !options.tools.some(t => t.name.startsWith('agent_'))

// The agent that takes over from one whose provider has no quota left (undefined: none can).
const standIn = (id, out) => {
  try {
    const config = createRequire(import.meta.url)(`${process.env.HARNESS_ROOT}/lib/config.js`)
    const loaded = config.load()
    out.add(loaded.agents.find(a => a.id === id)?.provider)
    return replacements(config.workersOf(loaded), id, out, config.tierOf)[0]
  } catch { return undefined }
}

// What a Claude or Codex agent said last, from a line of its output.
export function finalText(line) {
  try {
    const e = JSON.parse(line)
    const text = e.type === 'result' ? e.result : e.type === 'item.completed' && e.item?.type === 'agent_message' ? e.item.text : undefined
    return typeof text === 'string' && text.trim() ? text.trim() : undefined
  } catch {}
}

// A team member that ends is noted, so that forum_supervise reports for those that did not (forum/server.mjs).
export function reportEnd(name, text, cwd = process.cwd()) {
  const forum = process.env.MYRMIND_STORE ? join(process.env.MYRMIND_STORE, 'forum') : join(cwd, '.forum')
  if (!name || !existsSync(forum)) return
  mkdirSync(join(forum, '.state'), { recursive: true })
  writeFileSync(join(forum, '.state', `ended.${encodeURIComponent(name)}`), text || 'No final answer.')
}

export function apply(ctx) {
  const out = new Set() // providers without quota, for the rest of this turn
  const told = new Set()
  const exhausted = (agent, message, append) => {
    if (told.has(agent)) return
    told.add(agent)
    const next = standIn(agent, out)
    append({ event: 'exhausted', at: Date.now(), agent, message, next: next?.id })
    const tool = next && `agent_${next.id.replace(/-/g, '_')}`
    const order = `[MYRMIND] The agent "${agent}" stopped: its provider has no quota left (${message}). Do not launch it again, nor another model of the same provider. ${next
      ? `Give its unfinished task now to ${tool} ("${next.id}"), with the same instructions, and tell it to look first at what is already written in the files and to continue from there.`
      : 'No other provider can take over: finish what you can yourself and say what is left.'}`
    if (process.env.HARNESS_STEER) try { appendFileSync(process.env.HARNESS_STEER, `${JSON.stringify(order)}\n`) } catch {}
  }

  ctx.on('llm/stream', (options, next) => {
    const rules = writes(options) && !String(options.system ?? '').includes(LEAN_TITLE) && leanRules()
    return rules ? ctx.llm.stream({ ...options, system: [options.system, rules].filter(Boolean).join('\n\n') }) : next()
  })

  // The request is read-only: send a shortened copy instead (which this hook then lets through).
  ctx.on('llm/stream', (options, next) => options.tools?.some(long)
    ? ctx.llm.stream({ ...options, tools: options.tools.map(t => long(t) ? { ...t, description: SHORT, parameters: DELEGATE } : t) })
    : next())

  const file = process.env.HARNESS_EVENTS
  if (!file) return
  const append = line => {
    try {
      appendFileSync(file, `${JSON.stringify(line)}\n`)
    } catch (error) {
      ctx.logger.warn('agent-status: %o', error)
    }
  }
  const children = new Map() // child session id -> runId (in-process agents)
  const write = (event, info) => append({ event, at: Date.now(), runId: info.runId, provider: info.provider?.split('__')[0], stopReason: info.stopReason })
  ctx.on('subagent/start', info => { children.set(info.id, info.runId); write('start', info) })
  ctx.on('subagent/end', info => write('end', info))

  // Local agents run inside dsh: their usage is in their session log.
  const totals = new Map()
  ctx.on('session/event', (session, event) => {
    const runId = children.get(session.id)
    if (runId && event.type === 'tool/call') {
      const step = started(event.data.callId, event.data.name, event.data.arguments)
      if (step) append({ ...step, runId, key: runId })
    }
    if (runId && event.type === 'tool/result') {
      const m = event.data.message
      append({ ...ended(m?.toolCallId, m?.content, m?.isError), runId, key: runId })
    }
    const u = event.data?.usage
    if (!runId || !u || !/^assistant\/(message|attempt)$/.test(event.type)) return
    const t = totals.get(runId) ?? { in: 0, cached: 0, out: 0, calls: 0 }
    t.in += (u.inputTokens || 0) + (u.cacheReadTokens || 0) + (u.cacheWriteTokens || 0)
    t.cached += u.cacheReadTokens || 0
    t.out += u.outputTokens || 0
    t.calls++
    totals.set(runId, t)
    append({ event: 'usage', runId, key: runId, ...t })
  })

  // Claude and Codex agents are CLI processes: read the counters from their output.
  const service = ctx.subprocess
  const spawn = service.spawn
  let count = 0
  service.spawn = function (spec) {
    if (spec.env?.HARNESS_AGENT && spec.argv) {
      // Folders the human allowed (HARNESS_WRITABLE, set by the extension).
      const dirs = (process.env.HARNESS_WRITABLE || '').split(delimiter).filter(Boolean)
      // A hive agent gets the hive server and no other. It keeps the skills, like every agent, although their list
      // costs a Claude agent about 7,000 tokens at every step (mostly read from cache).
      const hive = spec.env.HARNESS_HIVE
      const lean = leanRules()
      if (spec.env.CLAUDE_CONFIG_DIR) {
        const tools = hive
          ? [CLAUDE_TOOLS, '--strict-mcp-config', '--mcp-config',
              JSON.stringify({ mcpServers: { forum: { command: process.execPath, args: [hive], env: { FORUM_AGENT: 'claude', ...(spec.env.HARNESS_NO_RUN ? { FORUM_CANNOT_RUN: '1' } : {}), ...(spec.env.HARNESS_FULL ? { HARNESS_FULL: '1' } : {}) } } } })]
          : [CLAUDE_TOOLS]
        spec = { ...spec, argv: [...spec.argv, '--tools', ...tools, ...dirs.flatMap(d => ['--add-dir', d]), ...(lean ? ['--append-system-prompt', lean] : [])] }
      }
      else {
        if (lean) spec = { ...spec, argv: [...spec.argv, '-c', `developer_instructions=${JSON.stringify(lean)}`] }
        if (hive) spec = { ...spec, argv: [...spec.argv, '-c', `mcp_servers.forum.command=${JSON.stringify(process.execPath)}`, '-c', `mcp_servers.forum.args=${JSON.stringify([hive])}`, '-c', 'mcp_servers.forum.env.FORUM_AGENT="codex"', ...(spec.env.HARNESS_FULL ? ['-c', 'mcp_servers.forum.env.HARNESS_FULL="1"'] : []), '-c', 'mcp_servers.forum.tool_timeout_sec=600'] }
        if (spec.env.HARNESS_CODEX_SANDBOX) spec = { ...spec, argv: [...spec.argv, '-c', `sandbox_mode=${JSON.stringify(spec.env.HARNESS_CODEX_SANDBOX)}`] }
        if (dirs.length) spec = { ...spec, argv: [...spec.argv, '-c', `sandbox_workspace_write.writable_roots=${JSON.stringify(dirs)}`] }
      }
    }
    if (process.env.HARNESS_DEBUG_ARGV) append({ event: 'argv', argv: spec.argv })
    const child = spawn.call(this, spec)
    const agent = spec.env?.HARNESS_AGENT
    if (agent && child.stdout) {
      const key = `${process.pid}-${Date.now()}-${++count}`
      let instance
      identify(child.stdin, agent, found => { instance ??= found })
      let rest = ''
      let last = '' // its final words
      // The handle of the shared subprocess service has a "done" promise; a plain process, a "close" event.
      const over = () => reportEnd(instance, last)
      if (child.done?.then) child.done.then(over, over)
      else child.on?.('close', over)
      child.stdout.on('data', data => {
        const lines = (rest + data).split('\n')
        rest = lines.pop()
        for (const line of lines) {
          last = finalText(line) ?? last
          const message = limitError(line)
          if (message) exhausted(agent, message, append)
        }
      })
      meter(child.stdout, usage => append({ event: 'usage', agent, instance, key, ...usage }), steps(step => append({ ...step, agent, instance, key })), actions(action => append({ event: 'action', at: Date.now(), agent, instance, ...action })))
    }
    return child
  }
  ctx.effect(() => () => { service.spawn = spawn })
}
