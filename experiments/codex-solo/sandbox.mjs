// The two confinements of the experiment, both enforced by the kernel through bubblewrap. Nothing of the host is
// visible but the system directories, read-only, and what is bound here by name. No network at all: the client
// reaches its provider through one unix socket, whose other end only accepts the hosts of the provider.
import { spawn } from 'node:child_process'
import { existsSync, realpathSync } from 'node:fs'
import { dirname, join } from 'node:path'

const base = ['--unshare-all', '--die-with-parent', '--new-session', '--clearenv', '--ro-bind', '/usr', '/usr',
  '--symlink', 'usr/bin', '/bin', '--symlink', 'usr/lib', '/lib', '--symlink', 'usr/lib64', '/lib64',
  '--proc', '/proc', '--dev', '/dev', '--tmpfs', '/tmp', ...['/etc/alternatives', '/etc/R', '/etc/ssl'].filter(existsSync).flatMap(p => ['--ro-bind', p, p])]

/** Runs the tests of the workspace: no secret, no network, no home, and the workspace can not be changed. */
export const testsArgs = (workspace, command) => [...base, '--ro-bind', workspace, '/sandbox/ws', '--chdir', '/sandbox/ws',
  '--setenv', 'PATH', '/usr/bin', '--setenv', 'HOME', '/tmp', '--setenv', 'LANG', 'C.UTF-8', ...command]

/** The directory holding the installed client (the package of the `codex` command on the PATH). */
export function clientRoot() {
  const found = (process.env.PATH ?? '').split(':').map(d => join(d, 'codex')).find(existsSync)
  if (!found) throw new Error('codex: client not found')
  return dirname(dirname(dirname(realpathSync(found))))
}

/** The client: its own private home, the workspace read-only, and the socket to the provider.
 *  auth: the only file of the user it sees, needed to sign its requests. */
export function clientArgs({ home, workspace, socket, auth = null, args = [], root = clientRoot(), command = null }) {
  const start = 'socat TCP-LISTEN:8080,bind=127.0.0.1,reuseaddr,fork UNIX-CONNECT:/sandbox/provider.sock & sleep 0.3; exec /usr/bin/node /opt/client/codex/bin/codex.js "$@"'
  return [...base, '--ro-bind', root, '/opt/client', '--bind', home, '/sandbox/home', '--ro-bind', workspace, '/sandbox/ws', '--bind', socket, '/sandbox/provider.sock',
    ...(auth ? ['--bind', auth, '/sandbox/home/.codex/auth.json'] : []),
    '--setenv', 'HOME', '/sandbox/home', '--setenv', 'CODEX_HOME', '/sandbox/home/.codex', '--setenv', 'PATH', '/usr/bin',
    '--setenv', 'HTTPS_PROXY', 'http://127.0.0.1:8080', '--setenv', 'LANG', 'C.UTF-8', '--chdir', '/sandbox/ws', '/usr/bin/sh', '-c', command ?? start, 'client', ...args]
}

/** One confined process, killed with all its children at the deadline. */
export function run(args, { input = '', timeoutMs = 60000, onStart } = {}) {
  return new Promise(resolve => {
    const child = spawn('/usr/bin/bwrap', args, { detached: true, env: {} })
    let stdout = ''
    let stderr = ''
    let timedOut = false
    const kill = () => { try { process.kill(-child.pid, 'SIGKILL') } catch { child.kill('SIGKILL') } }
    const timer = setTimeout(() => { timedOut = true; kill() }, timeoutMs)
    child.stdout.on('data', d => { stdout += d })
    child.stderr.on('data', d => { stderr += d })
    child.stdin.on('error', () => {})
    child.stdin.end(input)
    onStart?.(kill)
    child.on('error', e => { stderr += String(e) })
    child.on('close', code => { clearTimeout(timer); resolve({ code, stdout, stderr, timedOut }) })
  })
}
