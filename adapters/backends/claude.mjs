// The Claude client on a subscription, without any tool, inside its sandbox. Built from its documented options and
// tested with a stand-in only: no real call has verified it yet, and the access says so.
import { existsSync, mkdirSync, mkdtempSync, rmSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname, basename } from 'node:path'
import { clientArgs, run, confined } from '../sandbox.mjs'
import { proxy } from '../provider.mjs'

const HOSTS = ['api.anthropic.com:443', 'platform.claude.com:443', 'claude.ai:443']

/** @param {{model: string, effort?: string, loginDir: string, binary?: string}} config  loginDir: a CLAUDE_CONFIG_DIR */
export function claudeBackend({ model, effort, loginDir, binary }) {
  if (!confined()) throw new Error('claude: this access needs the Linux sandbox (bubblewrap)')
  if (!existsSync(join(loginDir, '.credentials.json'))) throw new Error(`claude: no login in ${loginDir}. Run: CLAUDE_CONFIG_DIR=${loginDir} claude auth login`)
  const found = binary ?? (process.env.PATH ?? '').split(':').map(d => join(d, 'claude')).find(existsSync)
  if (!found) throw new Error('claude: client not found on the PATH')
  const file = realpathSync(found)
  return {
    async ask({ prompt, schema, signal, timeoutMs = 300000 }) {
      const home = mkdtempSync(join(tmpdir(), 'myrmind-claude-'))
      mkdirSync(join(home, 'config'))
      const socket = join(home, 'provider.sock')
      const provider = await proxy(socket, [], HOSTS)
      const started = Date.now()
      try {
        // ANTHROPIC_API_KEY is not in the sandbox's environment: the paid API can not be used by mistake.
        const done = await run(clientArgs({ home, socket, binds: [['--ro-bind', dirname(file), '/opt/client'], ['--bind', loginDir, '/sandbox/home/config']],
          env: { CLAUDE_CONFIG_DIR: '/sandbox/home/config' }, command: `/opt/client/${basename(file)}`,
          args: ['-p', '--output-format', 'json', '--tools', '', '--safe-mode', '--strict-mcp-config', '--setting-sources', '', '--no-session-persistence',
            '--model', model, ...(effort ? ['--effort', effort] : []), '--json-schema', JSON.stringify(schema)] }),
        { input: prompt, timeoutMs, onStart: kill => signal?.addEventListener('abort', kill) })
        let answer = null
        try { answer = JSON.parse(done.stdout) } catch {}
        const u = answer?.usage
        const usage = { durationMs: Date.now() - started, source: 'measured', ...(u ? { input: u.input_tokens ?? 0, cacheRead: u.cache_read_input_tokens ?? 0,
          cacheWrite: u.cache_creation_input_tokens ?? 0, output: u.output_tokens ?? 0 } : {}) }
        if (done.code !== 0 || !answer || answer.is_error) {
          const said = String(answer?.result ?? (done.timedOut ? 'deadline passed' : `exit ${done.code}`))
          throw Object.assign(new Error(`claude: ${said.slice(0, 200)}`), { usage: u ? usage : null, limit: /usage limit|rate limit/i.test(said) })
        }
        return { text: answer.structured_output ? JSON.stringify(answer.structured_output) : answer.result, raw: done.stdout, usage }
      } finally {
        provider.close()
        rmSync(home, { recursive: true, force: true })
      }
    },
  }
}
