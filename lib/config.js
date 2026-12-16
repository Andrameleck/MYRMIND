// Single source of truth for the agents: config/providers.json -> dsh patch.
const fs = require('fs')
const path = require('path')
const os = require('os')
const health = require('./health')
const starter = require('./starter')
const { loadKeys, storeTyped } = require('./keys')

const ROOT = path.resolve(__dirname, '..')
// Last quota reading of the extension, given to the orchestrator while recent.
const QUOTAS = path.join(ROOT, 'config', 'quotas.json')
function quotaNote() {
  try {
    const { at, list } = JSON.parse(fs.readFileSync(QUOTAS, 'utf8'))
    if (Date.now() - at > 3 * 3600 * 1000) return ''
    const lines = list.filter(q => q.windows).map(q => `- ${q.id}: ${q.windows.map(w => `${w.label} ${w.used}% used`).join(', ')}`)
    return lines.length ? `\n## Quotas\n\n${lines.join('\n')}\n` : ''
  } catch { return '' }
}
const saveQuotas = quotas => fs.writeFileSync(QUOTAS, JSON.stringify(quotas))
const FILE = path.join(ROOT, 'config', 'providers.json')
// claude, codex: subscription accounts driven by their official CLI. openai: any API served over HTTP (the historical
// name of the type, kept so that saved files stay valid): OpenAI, Anthropic, Gemini, Mistral, OpenRouter, Ollama...
const TYPES = ['claude', 'codex', 'openai']
const PROTOCOLS = ['openai-completions', 'openai-responses', 'anthropic-messages', 'google-generative-ai']
const PRESETS = JSON.parse(fs.readFileSync(path.join(__dirname, 'presets.json'), 'utf8'))
// agent: the orchestrator works alone; subagents: it hands parallel tasks to sub-agents that do not talk to each other; squad: teams of agents with the forum; hive: agents that coordinate through a shared environment (forum/hive.mjs).
const MODES = ['agent', 'subagents', 'squad', 'hive']
const FORUM_MODES = ['squad', 'hive']
// Every reasoning level a client may offer; which ones apply depends on the model (lib/efforts.js).
const EFFORTS = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra']
const modeOf = config => config.orchestrator?.mode ?? 'hive'
// What the orchestrator and the agents may do without you. For each level: the permission mode of the two
// subscription clients, and the dsh sandbox (orchestrator and API agents).
const PERMISSIONS = {
  project: { claude: 'acceptEdits', codex: 'never', sandbox: 'workspace-write' },
  auto: { claude: 'auto', codex: 'approve-for-me', sandbox: 'workspace-write' },
  full: { claude: 'bypassPermissions', codex: 'dangerously-bypass-approvals-and-sandbox', sandbox: 'danger-full-access' },
}
// claudeCommands: the checkbox this setting replaces.
// The usual roles of a team (forum/roles.json), given to the orchestrator with its instructions.
const roles = () => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'forum', 'roles.json'), 'utf8')) } catch { return [] } }
const roleList = () => `## Roles

Pick from these when building a team, or define your own when none fits. In forum_team give the id(s) in "kind", a name for the role in "role" (the human's language) and, when it matters, what the member must know in "expertise": role, expertise and model are three separate choices. A small task may give two roles to one member; a critic or a verifier never reviews its own production. Take only the roles the task needs.

${roles().map(r => `- ${r.id}: when ${r.when}. Delivers ${r.delivers}. Reasoning: ${r.effort}.`).join('\n')}

Usual compositions, as examples and not recipes: complex feature: explorer, architect and critic, then builders in parallel, then integrator and verifier. Bug: explorer, builder, verifier. Scientific article: explorers, architect, builders, critic and verifier, integrator. Data analysis: explorer, architect, builder, verifier and critic. Minor change: one agent and an automated test, no team.

You lead: orchestrating is not a role to hand out, and the forum already keeps the spec and tickets, so no agent is needed for that.`
const permissionsOf = config => config.permissions ?? (config.claudeCommands ? 'auto' : 'project')
const COSTS = { free: 'free', low: 'low', medium: 'medium', high: 'high' }
const expand = p => p.replace(/^~(?=[\\/]|$)/, os.homedir())
// Local servers usually load far less than the model maximum.
const LOCAL_CONTEXT = 32768
// Paid hosted APIs have large windows: compacting at 32k would waste tokens.
const contextOf = a => Number(a.contextWindow) || (a.cost === 'free' ? LOCAL_CONTEXT : 128000)
const active = config => config.agents.filter(a => !a.disabled)
const isWorker = a => a.worker !== false && (!health.needsProbe(a) || health.answers(a))
const workersOf = config => active(config).filter(isWorker)
// How strong a model is, for the hive: 1 light, 2 medium, 3 expert. From its cost in the settings; a free or local
// model says nothing by its cost, so from its size (100 billion parameters and more counts as medium).
const TIERS = ['', 'light', 'medium', 'expert']
const tierOf = m => TIERS.indexOf(m.tier) > 0 ? TIERS.indexOf(m.tier)
  : ({ low: 1, medium: 2, high: 3 })[m.cost] ?? (/large|\d{3,} ?b\b/i.test(`${m.model} ${m.strengths ?? ''}`) ? 2 : 1)
// Who takes over the orchestrator when its account has no quota: one model of each other subscription, the closest level.
const fallbacksOf = (config, chosen, effort) => {
  const far = a => Math.abs(tierOf(a) - tierOf(chosen))
  const found = active(config).filter(a => a.type !== 'openai' && a.provider !== chosen.provider).sort((x, y) => far(x) - far(y))
  return found.filter((a, i) => found.findIndex(b => b.provider === a.provider) === i)
    .map(a => ({ name: a.id, runtime: a.type, model: a.model, effort: LEVELS.includes(effort) ? effort : 'medium', configDir: expand(a.configDir) }))
}
const toolName = id => `agent_${id.replace(/-/g, '_')}`
// The reasoning levels the orchestrator can give a subscription agent: one delegation tool each.
// "medium" has the plain tool name; the others end with __<level>.
const LEVELS = ['low', 'medium', 'high']
const variant = level => level === 'medium' ? '' : `__${level}`
// What lib/efforts.js found for each model.
const EFFORT_CACHE = path.join(ROOT, 'config', 'efforts.json')
const found = () => { try { return JSON.parse(fs.readFileSync(EFFORT_CACHE, 'utf8')) } catch { return {} } }
// Does the model take a reasoning level? Subscriptions do. For an API: the provider's setting if any, else yes for
// the protocols that have it built in, else what was detected on the server.
function reasons(a) {
  if (a.type !== 'openai') return true
  if (a.reasoning === 'yes' || a.reasoning === 'no') return a.reasoning === 'yes'
  if (['anthropic-messages', 'google-generative-ai'].includes(a.api)) return true
  return !!found()[a.id]?.levels?.length
}

// A provider is an account or a server; a model is a catalogue entry served by a
// provider. "agents" (derived, never saved) is each model with its provider's access.
function validate(config) {
  const text = (v, what) => { if (typeof v !== 'string' || !v.trim()) throw new Error(`${what} is required`) }
  const o = config.orchestrator ?? {}
  if (!EFFORTS.includes(o.effort)) throw new Error(`effort: ${EFFORTS.join(', ')}`)
  if (o.mode !== undefined && !MODES.includes(o.mode)) throw new Error('mode: agent, subagents, squad or hive')
  if (config.permissions !== undefined && !Object.hasOwn(PERMISSIONS, config.permissions)) throw new Error(`permissions: ${Object.keys(PERMISSIONS).join(', ')}`)
  const unique = (id, seen) => {
    if (!/^[a-z][a-z0-9-]{1,30}$/.test(id)) throw new Error(`invalid identifier: "${id}" (lowercase, digits, dashes)`)
    if (seen.has(id) || ['spawn', 'fork', 'claude-cli', 'orchestrator'].includes(id)) throw new Error(`identifier already used: ${id}`)
  }
  const providers = new Map()
  for (const p of config.providers ?? []) {
    unique(p.id, providers)
    if (!p.type) throw new Error(`choose the type of ${p.id}`)
    if (!TYPES.includes(p.type)) throw new Error(`unknown type: ${p.type}`)
    if (p.type === 'openai') {
      if (!/^https?:\/\/\S+$/.test(p.baseURL ?? '')) throw new Error(`address of ${p.id}: http(s)://… expected`)
      if (p.api !== undefined && !PROTOCOLS.includes(p.api)) throw new Error(`protocol of ${p.id}: ${PROTOCOLS.join(', ')}`)
      if (p.apiKeyEnv && !/^[A-Za-z_][A-Za-z0-9_]*$/.test(p.apiKeyEnv)) throw new Error('give the NAME of an environment variable, not the key')
    } else text(p.configDir, `account folder of ${p.id}`)
    providers.set(p.id, p)
  }
  const models = new Map()
  for (const m of config.models ?? []) {
    unique(m.id, models)
    if (!providers.has(m.provider)) throw new Error(`unknown provider for ${m.id}: ${m.provider}`)
    text(m.model, `model of ${m.id}`)
    if (m.short && !/^[a-z][a-z0-9-]{0,19}$/.test(m.short)) throw new Error(`short name of ${m.id}: lowercase, digits, dashes (20 max)`)
    if (!Object.hasOwn(COSTS, m.cost)) throw new Error(`usage level of ${m.id}: ${Object.keys(COSTS).join(', ')}`)
    if (m.contextWindow && !(Number(m.contextWindow) >= 8192)) throw new Error('context size: 8192 tokens at least')
    models.set(m.id, m)
  }
  // Nothing is configured yet on a first launch without a subscription.
  if (!models.size && !o.agent) return config
  if (!models.has(o.agent)) throw new Error('choose the orchestrator among the declared models')
  if (models.get(o.agent).disabled) throw new Error('the chosen orchestrator is disabled')
  return config
}

const resolve = config => ({ ...config, agents: (config.models ?? []).map(m => {
  const { type, configDir, baseURL, apiKeyEnv, api, reasoning } = config.providers.find(p => p.id === m.provider)
  return { ...m, type, configDir, baseURL, apiKeyEnv, api, reasoning }
}) })

const load = () => {
  loadKeys()
  return resolve(validate(JSON.parse(fs.readFileSync(FILE, 'utf8'))))
}

// JSON is valid YAML, so no value can break out of the generated patch.
function patch(config) {
  const rows = []
  const alone = modeOf(config) === 'agent'
  const noForum = !FORUM_MODES.includes(modeOf(config))
  const routes = {}
  const allowed = PERMISSIONS[permissionsOf(config)]
  for (const a of active(config)) {
    if (a.type === 'openai') {
      const levels = reasons(a) ? { reasoningEfforts: Object.fromEntries(LEVELS.map(l => [l, l])) } : {}
      routes[a.id] = { api: a.api || 'openai-completions', baseURL: a.baseURL, models: [{ id: a.model, contextWindow: contextOf(a), ...levels }], defaultMaxTokens: Math.min(32768, Math.floor(contextOf(a) / 4)), apiKeyEnv: a.apiKeyEnv || 'HARNESS_LOCAL_KEY' }
      if (alone || !isWorker(a)) continue
      for (const level of reasons(a) ? LEVELS : ['medium']) {
        const agentOptions = { provider: a.id, model: a.model, ...(reasons(a) ? { reasoningEffort: level } : {}) }
        rows.push({ id: `tool-subagent-${a.id}${variant(level)}`, name: '@deepseek-ai/dsh-tool-subagent', config: { provider: 'spawn', toolName: `${toolName(a.id)}${variant(level)}`, maxDepth: 1, agentOptions } })
      }
      continue
    }
    if (alone || a.worker === false) continue
    const claude = a.type === 'claude'
    // The forum server of THIS engine: the one registered in the account may belong to another installation, whose
    // mode would leave a hive agent without its tools.
    const hive = modeOf(config) === 'hive' ? { HARNESS_HIVE: path.join(ROOT, 'forum', 'server.mjs'), ...(claude && permissionsOf(config) === 'project' ? { HARNESS_NO_RUN: '1' } : {}) } : {}
    const env = { HARNESS_AGENT: a.id, HARNESS_MODE: modeOf(config), ...hive, ...(noForum ? { FORUM_OFF: '1' } : {}), ...(claude ? { CLAUDE_CONFIG_DIR: expand(a.configDir), CCO_TEAM_MEMBER: '1', MCP_TOOL_TIMEOUT: '600000', } : { CODEX_HOME: expand(a.configDir) }) }
    // NODE_OPTIONS takes forward slashes, also on Windows.
    const preload = `${process.env.NODE_OPTIONS ?? ''} --require "${path.join(__dirname, 'codex-effort.cjs').replaceAll('\\', '/')}"`.trim()
    for (const level of LEVELS) {
      const id = `${a.id}${variant(level)}`
      const effort = claude ? { CLAUDE_CODE_EFFORT_LEVEL: level } : { HARNESS_CODEX_EFFORT: level, NODE_OPTIONS: preload }
      // In "never" mode Codex keeps the sandbox of its own settings, which may be wider: pin it (plugins/dsh-agent-status).
      const pinned = !claude && permissionsOf(config) === 'project' ? { HARNESS_CODEX_SANDBOX: allowed.sandbox } : {}
      rows.push({
        id: `subagent-${id}`,
        name: `@deepseek-ai/dsh-subagent-${claude ? 'claude-code' : 'codex'}`,
        config: { providerName: id, model: a.model, permissionMode: claude ? allowed.claude : allowed.codex, env: { ...env, ...effort, ...pinned } },
      })
      rows.push({ id: `tool-subagent-${id}`, name: '@deepseek-ai/dsh-tool-subagent', config: { provider: id, toolName: `${toolName(a.id)}${variant(level)}`, maxDepth: 'provider-managed' } })
    }
  }
  const off = ['subagent-claude-code', 'tool-subagent-claude-code', 'subagent-codex', 'tool-subagent-codex'].map(id => ({ id, disabled: true }))
  if (alone) off.push(...['subagent-spawn-in-process', 'subagent-fork-in-process', 'tool-subagent', 'tool-subagent-fork', 'tool-subagent-control', 'tool-agent-team'].map(id => ({ id, disabled: true })))
  // Some models are not for the agents: no generic delegation either, which would create agents with the model of
  // the orchestrator, ticked or not.
  else if (active(config).some(a => a.worker === false)) off.push(...['tool-subagent', 'tool-subagent-fork', 'tool-agent-team'].map(id => ({ id, disabled: true })))
  const pi = Object.keys(routes).length ? [{ id: 'llm-pi-ai', config: { providers: routes } }] : []
  return [...off, ...pi, { insert: rows }]
}

// Added after the list of workers, so that a policy saved by the user gets it too.
const REASONING = `Reasoning level: for each agent whose model lists __low and __high tools, choose it as well as the model, by the tool you call: <tool>__low for mechanical, well specified or repetitive work; <tool> (medium) by default; <tool>__high for hard design, subtle bugs or a consequential review. Higher levels are slower and cost more. In forum_team, give each member the same level as "effort".`

// Added to the instructions of every mode: the extension shows this block as a form with choices (vscode/media/main.js).
const QUESTIONS = `## Asking the human

Whenever you need the human to answer or choose (framing questions, approval of a plan or a team), end your answer with one block in exactly this form, then end your turn:

\`\`\`ask
[
  { "question": "Which storage should it use?", "options": ["SQLite (recommended)", "PostgreSQL"] },
  { "question": "Which formats must it export?", "options": ["CSV (recommended)", "JSON", "Excel"], "multiple": true }
]
\`\`\`

At most 5 questions, 2 to 4 short options each, your recommended option first. "multiple": true when several can be chosen. Do not add an "other" option: the human can always write their own answer. Write the questions and options in the human's language, and do not repeat them outside the block.`

// extra: instructions that depend on the conversation (its wiki), added for the orchestrator.
function generate(extra = '') {
  const config = load()
  if (!config.agents.length) return config
  // Read by the hive to give each task to the right models: only those that can be launched.
  fs.writeFileSync(path.join(ROOT, 'config', 'tiers.json'), JSON.stringify(Object.fromEntries(workersOf(config).map(a => [a.id, tierOf(a)]))))
  const out = path.join(ROOT, 'dsh', 'agents.patch.yml')
  fs.writeFileSync(out, `# GENERATED from config/providers.json — do not edit.\n${JSON.stringify(patch(config), null, 2)}\n`)
  const profile = a => [modeOf(config) === 'hive' && `tier: ${TIERS[tierOf(a)]}`, `consumption: ${a.cost}`, a.strengths && `strong: ${a.strengths}`, a.weaknesses && `weak: ${a.weaknesses}`, a.tasks && `best for: ${a.tasks}`, Number(a.parallel) > 0 && `parallel: ${Number(a.parallel)}`]
    .filter(Boolean).join('; ').replace(/\s+/g, ' ')
  const order = { free: 0, low: 1, medium: 2, high: 3 }
  const workers = workersOf(config).sort((x, y) => order[x.cost] - order[y.cost]).map(a => `- ${toolName(a.id)}${!reasons(a) ? '' : ` (also ${toolName(a.id)}__low, ${toolName(a.id)}__high)`} — member agent id "${a.id}", agent name "${a.short || a.id}" (${a.model}) — ${profile(a)}`).join('\n')
    + (workersOf(config).some(reasons) ? `\n\n${REASONING}` : '')
  const rules = policy()
  const mode = modeOf(config)
  const note = workersOf(config).some(a => a.type === 'openai') ? '\nFree workers (no quota) take the parts they can do and whose result you can check. A free worker marked "parallel: N" can have at most N copies at once.\n' : ''
  fs.writeFileSync(path.join(ROOT, 'dsh', 'orchestrator.generated.md'), mode === 'agent' ? fs.readFileSync(path.join(ROOT, 'dsh', 'agent.md'), 'utf8') : mode === 'subagents' || mode === 'hive' ? `${fs.readFileSync(path.join(ROOT, 'dsh', `${mode}.md`), 'utf8')}\n## Workers\n\n${workers}\n${note}${quotaNote()}` : `${rules}\n## Workers\n\n${workers}\n${workersOf(config).some(a => a.type === 'openai') ? '\nFree workers (no quota) can be team members like the others; check their output cheaply. A free worker marked "parallel: N" can have at most N copies at once.\n' : ''}${quotaNote()}`)
  if (mode === 'squad') fs.appendFileSync(path.join(ROOT, 'dsh', 'orchestrator.generated.md'), `\n\n${roleList()}\n`)
  if (mode === 'hive') fs.appendFileSync(path.join(ROOT, 'dsh', 'orchestrator.generated.md'), `\n\n## Roles\n\nGive each task the "kind" that fits, if one does. Checking needs no task of its own: the hive has every delivery checked.\n\n${roles().map(r => `- ${r.id}: when ${r.when}.`).join('\n')}\n`)
  if (permissionsOf(config) === 'project') fs.appendFileSync(path.join(ROOT, 'dsh', 'orchestrator.generated.md'), '\n\n## Permissions\n\nAt this level the Claude agents (members and sub-agents) edit files but cannot run commands. Never ask one to run tests or a program: run what must be run yourself, once, when they have delivered.\n')
  fs.appendFileSync(path.join(ROOT, 'dsh', 'orchestrator.generated.md'), `\n\n${QUESTIONS}\n${extra ? `\n${extra}` : ''}`)
  const { agent, effort } = config.orchestrator
  const chosen = config.agents.find(x => x.id === agent)
  const instructions = path.join(ROOT, 'dsh', 'orchestrator.generated.md')
  const cli = chosen.type !== 'openai'
  const provider = cli ? `${chosen.type}-cli` : chosen.id
  const model = [
    // A subscription model gets the instructions from the adapter; a local one from the system prompt.
    cli
      ? { id: 'llm-claude-cli', config: { provider, runtime: chosen.type, model: chosen.model, effort, configDir: expand(chosen.configDir), instructionsFile: instructions, fallbacks: fallbacksOf(config, chosen, effort),
          // Deep reasoning can think for longer than the usual five minutes.
          timeoutMs: ['xhigh', 'max', 'ultra'].includes(effort) ? 900000 : 300000 } }
      : { id: 'system-prompt', config: { personaPrefix: fs.readFileSync(instructions, 'utf8').replace(/\{\{|\}\}/g, '') } },
    // An API orchestrator gets its reasoning level here; a subscription one through its adapter, above.
    { id: 'agent-default-model', config: { provider, model: chosen.model, ...(!cli && reasons(chosen) ? { reasoningEffort: LEVELS.includes(effort) ? effort : 'medium' } : {}) } },
    // Compact early (the CLI adapter resends the whole history); small local
    // windows need their own policy.
    { id: 'compaction-basic', config: {
      thresholdRatio: 0.2, retainTokens: 8000,
      modelPolicies: active(config).filter(a => a.type === 'openai').map(a => ({
        provider: a.id, model: a.model, thresholdRatio: 0.7, headroomTokens: 2048, maxTokens: 4096, retainTokens: Math.round(contextOf(a) * 0.15),
      })),
    } },
  ]
  // The forum plugin comes from orchestrator.patch.yml, applied before this file.
  if (!FORUM_MODES.includes(modeOf(config))) model.push({ id: 'mcp-forum', disabled: true })
  fs.writeFileSync(path.join(ROOT, 'dsh', 'orchestrator.model.yml'), `${JSON.stringify(model, null, 2)}\n`)
  return config
}

// The orchestrator policy: free text, edited from the settings tab.
const POLICY = path.join(ROOT, 'dsh', 'orchestrator.md')
const defaultPolicy = () => fs.readFileSync(path.join(ROOT, 'dsh', 'orchestrator.default.md'), 'utf8')
// orchestrator.md is the user's own copy (not in the repository): a fresh install has only the default.
const policy = () => fs.existsSync(POLICY) ? fs.readFileSync(POLICY, 'utf8') : defaultPolicy()

function savePolicy(text) {
  if (typeof text !== 'string' || !text.trim()) throw new Error('the policy cannot be empty (use “Default version”)')
  if (text.length > 20000) throw new Error('policy too long (20,000 characters max): it is read again at every call')
  fs.writeFileSync(POLICY, `${text.trimEnd()}\n`)
  return generate()
}

// A subscription provider just added comes with its usual models, and the first models give an orchestrator.
function complete(config) {
  let before = []
  try { before = JSON.parse(fs.readFileSync(FILE, 'utf8')).providers ?? [] } catch {}
  const models = [...(config.models ?? [])]
  for (const p of config.providers ?? []) {
    if (p.type === 'openai' || !p.id || before.some(b => b.id === p.id) || models.some(m => m.provider === p.id)) continue
    models.push(...starter.modelsFor(p, models.map(m => m.id)))
  }
  const orchestrator = config.orchestrator.agent ? config.orchestrator : { ...config.orchestrator, agent: starter.pick(models) }
  return { ...config, orchestrator, models }
}

function save({ agents, ...given }) {
  const config = complete(given)
  // A key typed in the settings never goes into the configuration file.
  storeTyped(config.providers ?? [])
  validate(config)
  fs.writeFileSync(FILE, `${JSON.stringify(config, null, 2)}\n`)
  return generate()
}

module.exports = { PERMISSIONS, permissionsOf, PRESETS, PROTOCOLS, EFFORTS, LEVELS, EFFORT_CACHE, reasons, saveQuotas, ROOT, policy, defaultPolicy, savePolicy, load, save, generate, patch, expand, toolName, tierOf, workersOf }
if (require.main === module) generate()
