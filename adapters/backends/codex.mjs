// The Codex client on a subscription, inside its sandbox. Verified against codex-cli 0.172.0; another version is refused.
//   managed: its model card is narrowed so that it offers the model no shell, patch, code or sub-agent.
//   native / hybrid: the client keeps its own tools and works in a private copy of the project, inside our sandbox (its own
//   can not run inside another). Sub-agents stay off.
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync, existsSync, mkdtempSync, rmSync, realpathSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { clientArgs, run, confined } from '../sandbox.mjs'
import { proxy } from '../provider.mjs'
import { isLimit } from './limit.mjs'
import { assertCodexModality } from '../codex-access.mjs'

export const VERIFIED = 'codex-cli 0.172.0'
const HOSTS = ['chatgpt.com:443', 'auth.openai.com:443']
const NARROW = { shell_type: 'disabled', apply_patch_tool_type: null, tool_mode: null, multi_agent_version: null, experimental_supported_tools: [],
  supports_search_tool: false, input_modalities: ['text'], use_responses_lite: false, node_repl_disabled: true }
const NO_AGENTS = ['multi_agent', 'multi_agent_v2', 'apps', 'plugins', 'goals', 'hooks', 'tool_suggest', 'browser_use', 'browser_use_external', 'computer_use', 'image_generation']
const OFF = [...NO_AGENTS, 'shell_tool', 'unified_exec', 'view_image', 'sleep_tool', 'shell_snapshot', 'skill_search', 'skill_mcp_dependency_install', 'deferred_tool_world_state', 'code_mode_host']

const command = () => {
  const found = (process.env.PATH ?? '').split(':').map(d => join(d, 'codex')).find(existsSync)
  if (!found) throw new Error('codex: client not found on the PATH')
  return realpathSync(found)
}

/** The arguments of one call. Exported for the tests: they are what the sandbox is asked to run. */
export function codexArgs({ model, effort, modality, session, fake }) {
  const common = ['--ignore-user-config', '--ignore-rules', '--skip-git-repo-check', '-m', model, '-c', `model_reasoning_effort=${effort}`, '-c', 'web_search="disabled"',
    '-c', 'approval_policy="never"', '-c', 'project_doc_max_bytes=0',
    ...(fake ? ['-c', 'model_provider=fake', '-c', 'model_providers.fake={name="fake",base_url="http://127.0.0.1:8080/v1",wire_api="responses"}'] : ['-c', 'forced_login_method="chatgpt"'])]
  const managed = modality === 'managed'
  // Only a client inside our sandbox may skip its own: the flag is meant for that, and it is the only way here.
  const mode = managed ? ['-c', 'sandbox_mode="read-only"', '-c', 'model_catalog_json="/sandbox/home/catalog.json"', '-c', 'skills.include_instructions=false',
    '-c', 'include_permissions_instructions=false', '-c', 'include_environment_context=false'] : ['--dangerously-bypass-approvals-and-sandbox']
  const off = ['--disable', ...(managed ? OFF : NO_AGENTS).flatMap((f, i) => i ? ['--disable', f] : [f])]
  const resume = session?.resume && session.provider ? ['resume', session.provider] : []
  return ['exec', ...resume, '--json', '--output-schema', '/sandbox/home/schema.json', ...common, ...mode, ...off, '-']
}

/** @param {{model: string, effort?: string, loginDir: string, allowEveryday?: boolean, homeDir?: string, test?: {upstream: (socket: string) => Promise<{close(): void}>}}} config
 *  loginDir: a CODEX_HOME holding the login to use. The everyday one only if the user says so.
 *  homeDir: where the client keeps its sessions, to resume them; else they are not kept. */
export function codexBackend({ model, effort = 'low', loginDir, allowEveryday = false, homeDir, test }) {
  if (!confined()) throw new Error('codex: this access needs the Linux sandbox (bubblewrap)')
  const auth = join(loginDir, 'auth.json')
  if (!test) {
    if (!existsSync(auth)) throw new Error(`codex: no login in ${loginDir}. Run: CODEX_HOME=${loginDir} codex login`)
    if (!allowEveryday && realpathSync(loginDir) === join(homedir(), '.codex')) throw new Error('codex: the everyday login is not used unless you allow it')
    const login = JSON.parse(readFileSync(auth, 'utf8'))
    if (login.auth_mode !== 'chatgpt' || login.OPENAI_API_KEY) throw new Error('codex: this login is not a subscription only')
  }
  const version = execFileSync('codex', ['--version'], { encoding: 'utf8' }).trim()
  if (version !== VERIFIED) throw new Error(`codex: the confinement was verified with ${VERIFIED}, this is ${version}`)
  const all = JSON.parse(execFileSync('codex', ['debug', 'models'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }))
  const card = all.models.find(m => m.slug === model)
  if (!card) throw new Error(`codex: model not in the catalog: ${model}`)
  const narrowed = { ...card, ...NARROW }
  delete narrowed.multi_agent_reasoning_effort
  const root = dirname(dirname(dirname(command())))

  return {
    resume: !!homeDir,
    /** @param {{prompt: string, schema: any, signal?: AbortSignal, timeoutMs?: number, modality?: string, workdir?: string, session?: {resume: boolean, provider?: string}}} o */
    async ask({ prompt, schema, signal, timeoutMs = 300000, modality = 'managed', workdir, session }) {
      assertCodexModality(modality)
      const kept = homeDir && session
      const home = kept ? homeDir : mkdtempSync(join(tmpdir(), 'myrmind-codex-'))
      mkdirSync(join(home, '.codex'), { recursive: true })
      const tmp = mkdtempSync(join(tmpdir(), 'myrmind-codex-run-'))
      writeFileSync(join(home, 'catalog.json'), JSON.stringify({ models: [narrowed] }))
      writeFileSync(join(home, 'schema.json'), JSON.stringify(schema))
      const socket = join(tmp, 'provider.sock')
      const provider = test ? await test.upstream(socket) : await proxy(socket, [], HOSTS)
      const started = Date.now()
      try {
        const done = await run(clientArgs({ home, socket, workspace: workdir ? { path: workdir, writable: modality === 'native' } : null,
          binds: [['--ro-bind', root, '/opt/client'], ...(test ? [] : [['--bind', auth, '/sandbox/home/.codex/auth.json']])],
          env: { CODEX_HOME: '/sandbox/home/.codex' }, command: '/usr/bin/node /opt/client/codex/bin/codex.js',
          args: codexArgs({ model, effort, modality, session, fake: !!test }) }),
        { input: prompt, timeoutMs, onStart: kill => signal?.addEventListener('abort', kill) })
        const events = done.stdout.split('\n').flatMap(line => { try { return [JSON.parse(line)] } catch { return [] } })
        const u = events.findLast(e => e.type === 'turn.completed')?.usage
        const usage = { durationMs: Date.now() - started, source: 'measured',
          ...(u ? { input: u.input_tokens - u.cached_input_tokens - (u.cache_write_input_tokens ?? 0), cacheRead: u.cached_input_tokens, cacheWrite: u.cache_write_input_tokens ?? 0,
            output: u.output_tokens, reasoning: u.reasoning_output_tokens } : {}) }
        const text = events.findLast(e => e.item?.type === 'agent_message')?.item.text
        if (done.code !== 0 || !text) {
          const why = events.findLast(e => e.type === 'turn.failed' || e.type === 'error')
          const said = String(why?.error?.message ?? why?.message ?? (done.timedOut ? 'deadline passed' : `exit ${done.code}`))
          if (process.env.MYRMIND_DEBUG) console.error(done.stderr.slice(-1500)); throw Object.assign(new Error(`codex: ${said.slice(0, 200)}`), { usage: u ? usage : null, limit: isLimit(said) })
        }
        return { text, raw: done.stdout, usage, session: events.find(e => e.type === 'thread.started')?.thread_id }
      } finally {
        provider.close()
        rmSync(tmp, { recursive: true, force: true })
        if (!kept) rmSync(home, { recursive: true, force: true })
      }
    },
  }
}
