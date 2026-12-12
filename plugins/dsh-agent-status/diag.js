// Why an agent consumes what it does: how its context grows, what its tool calls are for, and what fills the context
// (the longest tool outputs, the files read). Built from the stream the meter already reads: no model call.
const KINDS = [['tasks', /hive_next$/], ['waiting', /(hive_listen|forum_wait)$/], ['checking', /hive_check$/], ['talking', /(hive_|forum_)\w+$/]]
const FILE = /(?:^|[\s"'=])((?:[\w.@-]+\/)*[\w.@-]+\.(?:md|txt|js|mjs|cjs|ts|tsx|jsx|json|py|r|R|cpp|c|h|rs|go|java|css|html|ya?ml|toml|sh))(?=$|[\s"';:|)])/g
const READS = /^(Read|Bash)$/
const TOP = 3

const length = value => typeof value === 'string' ? value.length
  : Array.isArray(value) ? value.reduce((n, b) => n + (b?.text?.length ?? 0), 0)
  : value === undefined || value === null ? 0 : JSON.stringify(value).length

export function diagnosis() {
  const open = new Map()
  const calls = { working: 0, tasks: 0, checking: 0, talking: 0, waiting: 0 }
  const files = new Map()
  let outputs = []
  let first = 0, last = 0, peak = 0
  return {
    // Input of one model call: what the context held.
    context(tokens) {
      if (!tokens) return
      first ||= tokens
      last = tokens
      peak = Math.max(peak, tokens)
    },
    start(id, name, input) {
      if (!id || !name || open.has(id)) return
      let args = input
      if (typeof args === 'string') try { args = JSON.parse(args) } catch {}
      const what = String(args?.command ?? args?.file_path ?? args?.pattern ?? args?.path ?? args?.query ?? '')
      open.set(id, { name: name.replace(/^mcp__\w+?__/, ''), what })
      calls[KINDS.find(([, pattern]) => pattern.test(name))?.[0] ?? 'working']++
    },
    end(id, output) {
      const call = open.get(id)
      if (!call) return
      open.delete(id)
      const chars = length(output)
      outputs = [...outputs, { name: call.name, what: call.what.slice(0, 100), chars }].sort((a, b) => b.chars - a.chars).slice(0, TOP)
      if (!READS.test(call.name)) return
      const named = call.name === 'Read' ? [call.what] : [...new Set([...call.what.matchAll(FILE)].map(m => m[1]))]
      for (const file of named.filter(Boolean)) files.set(file, (files.get(file) ?? 0) + Math.round(chars / named.length))
    },
    snapshot: () => ({ first, last, peak, calls: { ...calls }, outputs, files: Object.fromEntries([...files].sort((a, b) => b[1] - a[1]).slice(0, 20)) }),
  }
}

// One entry per model call: what the agent did with it and what it cost. Read from the same stream; the call is
// reported once it is over, with the size of what its tools brought back into the context.
export function actions(report) {
  let current
  let written = 0 // output already attributed to calls
  const tool = (id, name, input) => {
    if (!current || !name || current.tools.some(t => t.id === id)) return
    let args = input
    if (typeof args === 'string') try { args = JSON.parse(args) } catch {}
    current.tools.push({ id, name: name.replace(/^mcp__\w+?__/, ''), what: String(args?.command ?? args?.file_path ?? args?.pattern ?? args?.path ?? args?.query ?? args?.task ?? '').slice(0, 160), chars: 0 })
  }
  const result = (id, output) => { const t = current?.tools.find(x => x.id === id); if (t) t.chars = length(output) }
  const flush = () => {
    if (current?.usage) {
      // Claude gives the output of a call before it is written: what the reply holds is the better floor.
      const out = Math.max(current.usage.out, Math.round((current.chars ?? 0) / 4))
      written += out
      report({ tools: current.tools.map(({ id, ...t }) => t), ...current.usage, out })
    }
    current = undefined
  }
  return line => {
    let e
    try { e = JSON.parse(line) } catch { return }
    const blocks = Array.isArray(e?.message?.content) ? e.message.content : []
    if (e?.type === 'assistant' && e.message?.usage) {
      if (current?.id !== e.message.id) { flush(); current = { id: e.message.id, tools: [] } }
      const u = e.message.usage
      current.usage = { in: (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0), cached: u.cache_read_input_tokens ?? 0, out: u.output_tokens ?? 0 }
      for (const b of blocks) {
        if (b.type === 'tool_use') tool(b.id, b.name, b.input)
        const key = b.id ?? b.type
        ;(current.parts ??= new Map()).set(key, (b.text ?? b.thinking ?? JSON.stringify(b.input ?? '')).length)
      }
      current.chars = [...(current.parts ?? [])].reduce((n, [, size]) => n + size, 0)
    }
    if (e?.type === 'user') for (const b of blocks) if (b.type === 'tool_result') result(b.tool_use_id, b.content)
    if (e?.type === 'result') {
      flush()
      // The exact total comes at the end: what no call accounted for gets its own line.
      const models = Object.values(e.modelUsage ?? {})
      const total = models.length ? models.reduce((n, m) => n + (m.outputTokens ?? 0), 0) : e.usage?.output_tokens ?? 0
      if (total > written) {
        report({ tools: [{ name: 'written text', what: '(not attributed to one call)', chars: 0 }], in: 0, cached: 0, out: total - written })
        written = total
      }
    }
    const item = e?.params?.item
    if (item?.id && ['commandExecution', 'fileChange', 'mcpToolCall'].includes(item.type)) {
      current ??= { tools: [] }
      if (e.method === 'item/started') tool(item.id, item.type === 'commandExecution' ? 'Bash' : item.type === 'fileChange' ? 'Edit' : item.tool, item.type === 'commandExecution' ? { command: item.command } : item.arguments)
      if (e.method === 'item/completed') result(item.id, item.aggregatedOutput ?? item.result?.content ?? item.result)
    }
    const last = e?.method === 'thread/tokenUsage/updated' && e.params?.tokenUsage?.last
    if (last) {
      current ??= { tools: [] }
      current.usage = { in: last.inputTokens ?? 0, cached: last.cachedInputTokens ?? 0, out: last.outputTokens ?? 0 }
      flush()
    }
  }
}
