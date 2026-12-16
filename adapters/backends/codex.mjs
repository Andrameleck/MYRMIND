// The Codex client on a subscription, without any tool, inside its sandbox. Its model card is narrowed so that it offers
// the model no shell, patch, code or sub-agent. Verified against codex-cli 0.172.0; another version is refused.
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync, existsSync, mkdtempSync, rmSync, realpathSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { clientArgs, run, confined } from '../sandbox.mjs'
import { proxy } from '../provider.mjs'

export const VERIFIED = 'codex-cli 0.172.0'
const HOSTS = ['chatgpt.com:443', 'auth.openai.com:443']
const NARROW = { shell_type: 'disabled', apply_patch_tool_type: null, tool_mode: null, multi_agent_version: null, experimental_supported_tools: [],
  supports_search_tool: false, input_modalities: ['text'], use_responses_lite: false, node_repl_disabled: true }
const OFF = ['shell_tool', 'unified_exec', 'view_image', 'apps', 'plugins', 'multi_agent', 'multi_agent_v2', 'image_generation', 'goals', 'hooks', 'tool_suggest',
  'sleep_tool', 'shell_snapshot', 'browser_use', 'browser_use_external', 'computer_use', 'skill_search', 'skill_mcp_dependency_install', 'deferred_tool_world_state', 'code_mode_host']

const command = () => {
  const found = (process.env.PATH ?? '').split(':').map(d => join(d, 'codex')).find(existsSync)
  if (!found) throw new Error('codex: client not found on the PATH')
  return realpathSync(found)
}

/** @param {{model: string, effort?: string, loginDir: string, allowEveryday?: boolean}} config
 *  loginDir: a CODEX_HOME holding the login to use. The everyday one only if the user says so. */
export function codexBackend({ model, effort = 'low', loginDir, allowEveryday = false }) {
  if (!confined()) throw new Error('codex: this access needs the Linux sandbox (bubblewrap)')
  const auth = join(loginDir, 'auth.json')
  if (!existsSync(auth)) throw new Error(`codex: no login in ${loginDir}. Run: CODEX_HOME=${loginDir} codex login`)
  if (!allowEveryday && realpathSync(loginDir) === join(homedir(), '.codex')) throw new Error('codex: the everyday login is not used unless you allow it')
  const version = execFileSync('codex', ['--version'], { encoding: 'utf8' }).trim()
  if (version !== VERIFIED) throw new Error(`codex: the confinement was verified with ${VERIFIED}, this is ${version}`)
  const login = JSON.parse(readFileSync(auth, 'utf8'))
  if (login.auth_mode !== 'chatgpt' || login.OPENAI_API_KEY) throw new Error('codex: this login is not a subscription only')
  const all = JSON.parse(execFileSync('codex', ['debug', 'models'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }))
  const card = all.models.find(m => m.slug === model)
  if (!card) throw new Error(`codex: model not in the catalog: ${model}`)
  const narrowed = { ...card, ...NARROW }
  delete narrowed.multi_agent_reasoning_effort
  const root = dirname(dirname(dirname(command())))

  return {
    async ask({ prompt, schema, signal, timeoutMs = 300000 }) {
      const home = mkdtempSync(join(tmpdir(), 'myrmind-codex-'))
      mkdirSync(join(home, '.codex'))
      writeFileSync(join(home, 'catalog.json'), JSON.stringify({ models: [narrowed] }))
      writeFileSync(join(home, 'schema.json'), JSON.stringify(schema))
      const socket = join(home, 'provider.sock')
      const provider = await proxy(socket, [], HOSTS)
      const started = Date.now()
      try {
        const done = await run(clientArgs({ home, socket, binds: [['--ro-bind', root, '/opt/client'], ['--bind', auth, '/sandbox/home/.codex/auth.json']],
          env: { CODEX_HOME: '/sandbox/home/.codex' }, command: '/usr/bin/node /opt/client/codex/bin/codex.js',
          args: ['exec', '--json', '--output-schema', '/sandbox/home/schema.json', '--ignore-user-config', '--ignore-rules', '--skip-git-repo-check', '-s', 'read-only', '-m', model,
            '-c', `model_reasoning_effort=${effort}`, '-c', 'web_search="disabled"', '-c', 'approval_policy="never"', '-c', 'project_doc_max_bytes=0',
            '-c', 'model_catalog_json="/sandbox/home/catalog.json"', '-c', 'skills.include_instructions=false', '-c', 'include_permissions_instructions=false',
            '-c', 'include_environment_context=false', '-c', 'forced_login_method="chatgpt"', ...OFF.flatMap(f => ['--disable', f]), '-'] }),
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
          throw Object.assign(new Error(`codex: ${said.slice(0, 200)}`), { usage: u ? usage : null, limit: /usage limit|rate limit/i.test(said) })
        }
        return { text, raw: done.stdout, usage }
      } finally {
        provider.close()
        rmSync(home, { recursive: true, force: true })
      }
    },
  }
}
