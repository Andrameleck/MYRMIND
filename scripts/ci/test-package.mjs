// The packaged extension, unzipped: it holds one engine and nothing of the earlier architecture, and its engine answers.
//   node scripts/ci/test-package.mjs <unzipped vsix>/extension
import './core/isolate.mjs'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

if (!process.argv[2]) { console.log('skipped: give the unzipped package (…/extension)'); process.exit(0) }
const ext = resolve(process.argv[2])
const engine = join(ext, 'engine')
const manifest = JSON.parse(readFileSync(join(ext, 'package.json'), 'utf8'))

// one engine: the single core, and no second one
for (const dir of ['core', 'strategies', 'adapters', 'app']) assert.ok(existsSync(join(engine, dir)), `engine/${dir} is shipped`)
for (const old of ['forum', 'lib', 'plugins', 'dsh', 'config', 'scripts']) assert.ok(!existsSync(join(engine, old)), `engine/${old} is not shipped`)
for (const old of ['session.js', 'solo.js', 'setup.js', 'experimental.js', 'root.txt']) assert.ok(!existsSync(join(ext, old)), `${old} is not shipped`)
assert.ok(existsSync(join(engine, 'vendor', 'mattpocock-skills', '.claude-plugin', 'plugin.json')), 'the bundled skills are shipped')
assert.ok(!existsSync(join(engine, 'node_modules')) && !manifest.dependencies, 'no dependency')
assert.deepEqual(manifest.contributes.commands.map(c => c.command), ['myrmind.open', 'myrmind.deleteMarkedBackup', 'myrmind.setAsideLogin'], 'the view and the two maintenance commands')
assert.ok(!JSON.stringify(manifest.contributes.configuration).includes('experimental'), 'no experimental switch')
assert.ok(!JSON.stringify(manifest).includes('newCore'))

// its engine answers, on a configuration of its own
const config = mkdtempSync(join(tmpdir(), 'myrmind-pkg-'))
const call = request => {
  const r = spawnSync(process.execPath, [join(engine, 'app', 'cli.mjs')], { input: `${JSON.stringify(request)}\n`, encoding: 'utf8', env: { ...process.env, NODE_NO_WARNINGS: '1', MYRMIND_CONFIG_HOME: config } })
  return JSON.parse(r.stdout.trim().split('\n').pop())
}
const got = call({ op: 'config.get' })
assert.equal(got.type, 'result'); assert.equal(got.result.config.permissions, 'project'); assert.equal(got.result.skills.included > 0, true)
assert.equal(call({ op: 'profiles.list' }).result.roles.length, 6)
assert.equal(call({ op: 'nonsense' }).type, 'error')
console.log(`package ok: ${readdirSync(engine).join(', ')}`)
