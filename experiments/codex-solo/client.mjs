// The subscription client, used without any tool: it receives a prompt and returns an answer in a fixed shape.
// Its model card is narrowed so that it offers the model no shell, no patch, no code, no sub-agent; MYRMIND does the
// writing and the testing. Specific to one provider, on purpose outside core/ and strategies/.
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { clientArgs, run, clientRoot } from './sandbox.mjs'

// A login of its own for the experiment, so that the everyday one is never mounted. The user creates it once:
//   CODEX_HOME=<ISOLATED> codex login
export const ISOLATED = join(homedir(), '.local', 'share', 'myrmind-experiments', 'codex-home')
const own = join(ISOLATED, 'auth.json')
export const AUTH = existsSync(own) ? own : join(homedir(), '.codex', 'auth.json')

/** Which of these files hold a value of the credentials. Values are compared, never shown. */
export function leaks(files, auth = AUTH) {
  const secrets = []
  const walk = v => { if (typeof v === 'string') { if (v.length >= 20 && Number.isNaN(Date.parse(v))) secrets.push(v) } else if (v && typeof v === 'object') Object.values(v).forEach(walk) }
  walk(JSON.parse(readFileSync(auth, 'utf8')))
  return files.filter(f => { const data = readFileSync(f); return secrets.some(s => data.includes(s)) })
}
export const MODEL = 'gpt-6.1-sol'
export const EFFORT = 'low'
const NARROW = { shell_type: 'disabled', apply_patch_tool_type: null, tool_mode: null, multi_agent_version: null, experimental_supported_tools: [],
  supports_search_tool: false, input_modalities: ['text'], use_responses_lite: false, node_repl_disabled: true }
const OFF = ['shell_tool', 'unified_exec', 'view_image', 'apps', 'plugins', 'multi_agent', 'multi_agent_v2', 'image_generation', 'goals', 'hooks', 'tool_suggest',
  'sleep_tool', 'shell_snapshot', 'browser_use', 'browser_use_external', 'computer_use', 'skill_search', 'skill_mcp_dependency_install', 'deferred_tool_world_state', 'code_mode_host']

export function catalog(model = MODEL) {
  const all = JSON.parse(execFileSync('codex', ['debug', 'models'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }))
  const card = all.models.find(m => m.slug === model)
  if (!card) throw new Error(`model not in the catalog: ${model}`)
  const narrowed = { ...card, ...NARROW }
  delete narrowed.multi_agent_reasoning_effort
  return { models: [narrowed] }
}

export const version = () => execFileSync('codex', ['--version'], { encoding: 'utf8' }).trim()

/** The login must be a subscription, with no key of the paid API, and not about to be renewed inside the sandbox. */
export function login(path = AUTH, now = Date.now()) {
  const auth = JSON.parse(readFileSync(path, 'utf8'))
  return { subscription: auth.auth_mode === 'chatgpt', apiKey: !!auth.OPENAI_API_KEY, ageDays: (now - Date.parse(auth.last_refresh)) / 86400000 }
}

function home(dir) {
  mkdirSync(join(dir, '.codex'), { recursive: true })
  writeFileSync(join(dir, 'catalog.json'), JSON.stringify(catalog()))
  return dir
}

const flags = fake => ['--ignore-user-config', '--ignore-rules', '--skip-git-repo-check', '-s', 'read-only', '-m', MODEL,
  '-c', `model_reasoning_effort=${EFFORT}`, '-c', 'web_search="disabled"', '-c', 'approval_policy="never"', '-c', 'project_doc_max_bytes=0',
  '-c', 'model_catalog_json="/sandbox/home/catalog.json"', '-c', 'skills.include_instructions=false', '-c', 'include_permissions_instructions=false',
  '-c', 'include_environment_context=false', ...(fake ? ['-c', 'model_provider=fake', '-c', 'model_providers.fake={name="fake",base_url="http://127.0.0.1:8080/v1",wire_api="responses"}']
    : ['-c', 'forced_login_method="chatgpt"']), ...OFF.flatMap(f => ['--disable', f])]

const rollouts = dir => existsSync(dir) ? readdirSync(dir, { recursive: true }).filter(f => String(f).endsWith('.jsonl')).map(f => join(dir, String(f))) : []

/** One activation. Everything raw is returned; a number the client did not give is absent. */
export async function ask({ dir, workspace, socket, fake = false, prompt, schema, timeoutMs, onStart }) {
  home(dir)
  writeFileSync(join(dir, 'schema.json'), JSON.stringify(schema))
  const started = Date.now()
  const done = await run(clientArgs({ home: dir, workspace, socket, auth: fake ? null : AUTH, root: clientRoot(),
    args: ['exec', '--json', '--output-schema', '/sandbox/home/schema.json', ...flags(fake), '-'] }), { input: prompt, timeoutMs, onStart })
  const events = done.stdout.split('\n').flatMap(line => { try { return [JSON.parse(line)] } catch { return [] } })
  const usage = events.findLast(e => e.type === 'turn.completed')?.usage ?? null
  const text = events.findLast(e => e.item?.type === 'agent_message')?.item.text ?? null
  const session = rollouts(join(dir, '.codex', 'sessions')).flatMap(f => readFileSync(f, 'utf8').split('\n').flatMap(line => { try { return [JSON.parse(line)] } catch { return [] } }))
  const requests = session.filter(e => e.payload?.type === 'token_count' && e.payload.info).length
  const instructions = session.find(e => e.type === 'session_meta')?.payload.base_instructions
  return { ...done, events, text, usage, durationMs: Date.now() - started, requests: requests || null, session,
    instructionsChars: (typeof instructions === 'string' ? instructions : instructions?.text)?.length ?? null }
}

/** The quota of the subscription, asked from inside the same sandbox. No model is called. */
export async function quota({ dir, workspace, socket, timeoutMs = 30000 }) {
  home(dir)
  const { spawn } = await import('node:child_process')
  return new Promise(resolve => {
    const child = spawn('/usr/bin/bwrap', clientArgs({ home: dir, workspace, socket, auth: AUTH, args: ['app-server', '--listen', 'stdio://'] }), { env: {}, detached: true })
    let buffer = ''
    const end = value => { clearTimeout(timer); try { process.kill(-child.pid, 'SIGKILL') } catch { child.kill('SIGKILL') } resolve(value) }
    const timer = setTimeout(() => end({ error: 'no answer' }), timeoutMs)
    const send = m => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n')
    child.stdin.on('error', () => {})
    child.on('close', () => end({ error: 'client ended' }))
    child.stdout.on('data', d => {
      const lines = (buffer += d).split('\n')
      buffer = lines.pop()
      for (const line of lines) {
        let m
        try { m = JSON.parse(line) } catch { continue }
        if (m.id === 1) { send({ method: 'initialized' }); send({ id: 2, method: 'account/rateLimits/read', params: {} }) }
        // The account identifier is of no use to the experiment and is not kept.
        if (m.id === 2) end(m.result ? { ...m.result, accountId: undefined } : { error: m.error?.message })
      }
    })
    send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'myrmind-experiment', title: 'myrmind-experiment', version: '0.1.0' } } })
  })
}

export const scratch = () => { const dir = join(tmpdir(), `myrmind-client-${process.pid}-${Math.random().toString(36).slice(2, 8)}`); mkdirSync(dir, { recursive: true }); return dir }
