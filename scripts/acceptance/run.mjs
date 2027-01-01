// Install ONE already-built VSIX in a real, disposable VS Code. No target source is loaded.
// node scripts/acceptance/run.mjs <vsix> <report.json>
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { spawn, spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'node:net'
import { acceptanceEnvironment } from './environment.mjs'
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const require = createRequire(join(repo, 'tools/acceptance/package.json'))
const [vsixArg, reportArg] = process.argv.slice(2)
assert.ok(vsixArg && reportArg, 'give the built VSIX and report path')
const vsix = resolve(vsixArg), reportFile = resolve(reportArg)
mkdirSync(dirname(reportFile), { recursive: true })
// A failed retry can never leave a successful report from an earlier attempt.
rmSync(reportFile, { force: true })
const diagnostics = join(repo, 'dist', 'acceptance-diagnostics', process.platform)
mkdirSync(diagnostics, { recursive: true })
// macOS IPC sockets have a 104-byte path limit; its default /var/folders
// temp prefix plus our isolated runtime directory can exceed it.
const root = mkdtempSync(join(process.platform === 'darwin' ? '/tmp' : tmpdir(), 'myrmind-vscode-'))
const d = n => join(root, n)
for (const name of ['home', 'data', 'config', 'workspace', 'profile/User', 'extensions', 'harness', 'tmp', 'runtime']) mkdirSync(d(name), { recursive: true })
// A remote editor's hooks, preload scripts, credentials and state never enter the helper.
const wantedCommit = process.env.GITHUB_SHA ?? ''
const env = { ...acceptanceEnvironment(process.env, root), ACCEPTANCE_ROOT: root, ACCEPTANCE_NODE: process.execPath, ACCEPTANCE_REPO: repo,
  MYRMIND_DEBUG: '1', ACCEPTANCE_COMMIT: wantedCommit, ACCEPTANCE_VERSION: JSON.parse(readFileSync(join(repo, 'vscode/package.json'))).version }
for (const name of Object.keys(process.env)) delete process.env[name]
Object.assign(process.env, env)
const { downloadAndUnzipVSCode, runTests, runVSCodeCommand } = require('@vscode/test-electron')
const { diagnose } = require(join(repo, 'scripts/acceptance/cdp.cjs'))
// runTests merges its parent environment; the parent is already allowlisted too.
Object.assign(process.env, env)
const logFile = join(diagnostics, 'vscode.log')
writeFileSync(logFile, '')
for (const stream of [process.stdout, process.stderr]) {
  const write = stream.write.bind(stream)
  stream.write = (chunk, ...args) => { appendFileSync(logFile, chunk); return write(chunk, ...args) }
}
assert.match(env.ACCEPTANCE_COMMIT, /^[0-9a-f]{40}$/, 'GITHUB_SHA must identify the tested commit explicitly')
writeFileSync(d('workspace/sum.sh'), 'echo $(( $1 - $2 ))\n')
writeFileSync(d('profile/User/settings.json'), JSON.stringify({ 'telemetry.telemetryLevel': 'off', 'update.mode': 'none', 'extensions.autoUpdate': false,
  'extensions.autoCheckUpdates': false, 'workbench.enableExperiments': false, 'security.workspace.trust.enabled': false,
  'myrmind.node': process.execPath, 'myrmind.approval': 'never', 'window.dialogStyle': 'custom' }))
writeFileSync(d('profile/User/keybindings.json'), JSON.stringify([{ key: 'ctrl+alt+m', command: 'myrmind.open' }]))
writeFileSync(d('harness/package.json'), JSON.stringify({ name: 'myrmind-acceptance-driver', publisher: 'local', version: '1.0.0', engines: { vscode: '^1.100.0' } }))
const options = { version: '1.108.2', cachePath: d('vscode-download') }
const profileArgs = [`--user-data-dir=${d('profile')}`, `--extensions-dir=${d('extensions')}`]
// Without a display (a developer's headless Linux) the window is drawn nowhere.
const screen = process.platform === 'linux' && !env.DISPLAY ? ['--ozone-platform=headless'] : []
const freePort = async () => { const server = createServer(); await new Promise(r => server.listen(0, '127.0.0.1', r)); const { port } = server.address(); await new Promise(r => server.close(r)); return port }
let provider
const report = { platform: process.platform, version: env.ACCEPTANCE_VERSION, commit: env.ACCEPTANCE_COMMIT,
  sha256: createHash('sha256').update(readFileSync(vsix)).digest('hex'), status: 'failed', checks: {},
  conditions: { reportSchema: 1, organisation: 'solo', modality: 'managed', sessionPolicy: 'two-process-restart', model: 'fake-model',
    provider: 'loopback fixture', routing: 'fixed', expectedMissionState: { status: null, task: 'goal', taskState: 'review' }, adaptive: 'default Solo policy' } }
try {
  provider = spawn(process.execPath, [join(repo, 'scripts/visual-fixture-provider.mjs'), '0'], { env, stdio: ['ignore', 'pipe', 'inherit'] })
  env.ACCEPTANCE_PROVIDER_PORT = await new Promise((resolvePort, reject) => {
    let buffer = ''
    const timer = setTimeout(() => reject(new Error('fake provider startup timed out')), 15000)
    provider.on('error', reject)
    provider.on('exit', code => reject(new Error(`fake provider exited ${code}`)))
    provider.stdout.on('data', chunk => { buffer += chunk; const m = /127\.0\.0\.1:(\d+)/.exec(buffer); if (m) { clearTimeout(timer); resolvePort(m[1]) } })
  })
  console.log('acceptance: downloading pinned VS Code')
  const vscodeExecutablePath = await downloadAndUnzipVSCode(options)
  console.log('acceptance: download complete; installing VSIX in disposable profile')
  const installed = await runVSCodeCommand([...profileArgs, '--install-extension', vsix, '--force'], { ...options, spawn: { env, timeout: 120000 } })
  console.log(installed.stdout, installed.stderr)
  assert.doesNotMatch(installed.stdout + installed.stderr, /Ignoring option.*(?:user-data-dir|extensions-dir)|Installing extensions on /i, 'VS Code CLI forwarded installation instead of using the disposable profile')
  const listing = await runVSCodeCommand([...profileArgs, '--list-extensions', '--show-versions'], { ...options, spawn: { env, timeout: 120000 } })
  assert.ok(listing.stdout.toLowerCase().split(/\r?\n/).includes(`andrameleck.curia@${report.version}`), `installed version missing: ${listing.stdout}`)
  report.checks.installation = true
  // Restart the whole VS Code/extension host on the SAME profile, project and data.
  // This includes reloading the extension and webview, and leaves no in-memory state to pass the persistence checks.
  for (const phase of ['mission', 'reload']) {
    console.log(`acceptance phase: ${phase} (${process.platform}, VS Code ${options.version})`)
    const port = await freePort()
    let timedOut = false, forceTimer
    // Keep test-electron from process.exit() on forced SIGINT before our report/cleanup.
    const preserveCleanup = () => {}
    process.on('SIGINT', preserveCleanup)
    const phaseTimer = setTimeout(async () => {
      timedOut = true
      console.error(`acceptance: ${phase} phase timed out; collecting diagnostics and stopping VS Code`)
      await diagnose(port, diagnostics, phase).catch(console.error)
      if (process.platform === 'darwin') {
        const capture = spawnSync('/usr/sbin/screencapture', ['-x', join(diagnostics, `desktop-${phase}.png`)], { env, timeout: 5000 })
        if (capture.status !== 0) console.error('acceptance: native screenshot unavailable', capture.stderr?.toString())
      }
      process.emit('SIGINT') // test-electron owns graceful/forced process-tree shutdown
      forceTimer = setTimeout(() => process.emit('SIGINT'), 10000)
    }, 180000)
    try {
      await runTests({ vscodeExecutablePath, extensionDevelopmentPath: d('harness'), extensionTestsPath: join(repo, 'scripts/acceptance/host.cjs'),
        extensionTestsEnv: { ...env, ACCEPTANCE_PHASE: phase, ACCEPTANCE_CDP_PORT: String(port), ACCEPTANCE_DIAGNOSTICS: diagnostics },
        launchArgs: [d('workspace'), ...profileArgs, ...screen, '--new-window', '--disable-telemetry', '--disable-updates', '--skip-welcome', '--skip-release-notes',
          '--remote-debugging-address=127.0.0.1', `--remote-debugging-port=${port}`, '--password-store=basic', '--use-inmemory-secretstorage',
          '--disable-extension=vscode.github-authentication', '--disable-extension=vscode.microsoft-authentication'] })
    } finally {
      clearTimeout(phaseTimer); clearTimeout(forceTimer)
      process.removeListener('SIGINT', preserveCleanup)
    }
    assert.equal(timedOut, false, `${phase} phase exceeded its deadline`)
    const phaseReport = JSON.parse(readFileSync(d(`${phase}.json`), 'utf8'))
    assert.equal(phaseReport.status, 'passed')
    Object.assign(report.checks, phaseReport.checks)
    report.vscodeVersion = phaseReport.vscodeVersion
  }
  // The permission dialog, in an ordinary window: the same profile, project and installed VSIX, the configuration set to "ask".
  console.log('acceptance phase: confirm')
  const config = JSON.parse(readFileSync(join(d('config'), 'config.json'), 'utf8'))
  writeFileSync(join(d('config'), 'config.json'), JSON.stringify({ ...config, profile: 'confirm' }))
  writeFileSync(d('workspace/sum.sh'), 'echo $(( $1 - $2 ))\n')
  const port = await freePort()
  await require(join(repo, 'scripts/acceptance/confirm.cjs')).confirm({ executable: vscodeExecutablePath, env, port, diagnostics, file: d('workspace/sum.sh'),
    args: [d('workspace'), ...profileArgs, ...screen, '--new-window', '--no-sandbox', '--disable-gpu-sandbox', '--disable-telemetry', '--disable-updates', '--skip-welcome', '--skip-release-notes', '--disable-workspace-trust',
      '--remote-debugging-address=127.0.0.1', `--remote-debugging-port=${port}`, '--password-store=basic', '--use-inmemory-secretstorage',
      '--disable-extension=vscode.github-authentication', '--disable-extension=vscode.microsoft-authentication'] })
  report.checks.confirmationDialog = true
  for (const check of ['confirmationDialog', 'installation', 'activation', 'panel', 'embeddedEngine', 'managedMission', 'result', 'historyAfterReload', 'settingsAfterReload', 'confinement']) assert.equal(report.checks[check], true, `missing ${check}`)
  report.status = 'passed'
} catch (error) {
  report.error = error.stack ?? String(error)
  console.error(report.error)
  process.exitCode = 1
} finally {
  provider?.kill()
  if (report.status !== 'passed' && existsSync(d('profile/logs'))) cpSync(d('profile/logs'), join(diagnostics, 'profile-logs'), { recursive: true })
  writeFileSync(reportFile, JSON.stringify(report, null, 2) + '\n')
  console.log(JSON.stringify(report))
  // Only a directory created by this invocation is removed. No VS Code/user data is touched.
  if (existsSync(root)) rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 })
}
