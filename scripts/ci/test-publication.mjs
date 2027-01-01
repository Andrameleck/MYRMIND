// What a publication refuses (scripts/publication.mjs), which commit may be published (scripts/publication-plan.mjs) and
// what the workflows let through. No network.
// Run: node --test scripts/ci/test-publication.mjs
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ACCEPTANCE_CHECKS, ACCEPTANCE_PLATFORMS, decide, differences, inspect, readAcceptance, validateAcceptance } from '../publication.mjs'
import { plan, readSettings } from '../publication-plan.mjs'

const asked = { version: '1.2.3', commit: 'abc', skills: 'def', changelog: '# Changelog\n\n## 1.2.3\n- x\n' }
const candidate = { version: '1.2.3', commit: 'a'.repeat(40), sha256: 'b'.repeat(64) }
const acceptance = () => ACCEPTANCE_PLATFORMS.map(platform => ({
  ...candidate, platform, status: 'passed', checks: Object.fromEntries(ACCEPTANCE_CHECKS.map(check => [check, true]))
}))

test('only all three complete recipes of the identical candidate pass the gate', () => {
  assert.doesNotThrow(() => validateAcceptance(acceptance(), candidate))
  assert.doesNotThrow(() => validateAcceptance(acceptance().reverse(), candidate))
  for (const reports of [undefined, [], acceptance().slice(1), [...acceptance(), acceptance()[0]]])
    assert.throws(() => validateAcceptance(reports, candidate), /exactly three/)
  const duplicate = acceptance(); duplicate[2] = duplicate[0]
  assert.throws(() => validateAcceptance(duplicate, candidate), /duplicate/)
  for (const platform of [null, 'ubuntu-latest', 'freebsd']) {
    const reports = acceptance(); reports[0].platform = platform
    assert.throws(() => validateAcceptance(reports, candidate), /unknown acceptance platform/)
  }
})

test('failed, skipped, cancelled and incomplete recipes never authorize publication', () => {
  for (const platform of ACCEPTANCE_PLATFORMS) {
    for (const status of [undefined, 'failed', 'skipped', 'cancelled', true]) {
      const reports = acceptance(); reports.find(r => r.platform === platform).status = status
      assert.throws(() => validateAcceptance(reports, candidate), /did not pass/)
    }
    for (const check of ACCEPTANCE_CHECKS) {
      for (const result of [undefined, false, 'true', 'skipped']) {
        const reports = acceptance(); reports.find(r => r.platform === platform).checks[check] = result
        assert.throws(() => validateAcceptance(reports, candidate), new RegExp(`required check ${check}`))
      }
    }
  }
})

test('a report for a different version, commit or VSIX is rejected on every OS', () => {
  for (const platform of ACCEPTANCE_PLATFORMS) {
    for (const field of ['version', 'commit', 'sha256']) {
      const reports = acceptance(); reports.find(r => r.platform === platform)[field] = 'other'
      assert.throws(() => validateAcceptance(reports, candidate), new RegExp(`${field} does not match`))
    }
  }
})

test('downloaded evidence must be complete JSON reports, including nested artifact folders', () => {
  const dir = mkdtempSync(join(tmpdir(), 'acceptance-'))
  for (const report of acceptance()) {
    const folder = join(dir, `acceptance-${report.platform}`)
    mkdirSync(folder)
    writeFileSync(join(folder, 'report.json'), JSON.stringify(report))
  }
  assert.equal(readAcceptance(dir, candidate).length, 3)
  assert.throws(() => readAcceptance(undefined, candidate), /directory is required/)
  writeFileSync(join(dir, 'unexpected.log'), 'not a report')
  assert.throws(() => readAcceptance(dir, candidate), /unexpected acceptance file/)
})
function unzipped({ manifest = {}, build = {}, extra = {} } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'pub-'))
  const all = {
    'extension/package.json': JSON.stringify({ publisher: 'Andrameleck', name: 'curia', version: '1.2.3', ...manifest }),
    'extension/engine/build.json': JSON.stringify({ version: '1.2.3', commit: 'abc', dirty: false, skills: 'def', ...build }),
    ...extra
  }
  for (const [path, text] of Object.entries(all)) { mkdirSync(dirname(join(dir, path)), { recursive: true }); writeFileSync(join(dir, path), text) }
  return dir
}

test('a package that is what was asked for has no problem', () => assert.deepEqual(inspect(unzipped(), asked), []))

test('another identifier, version, commit, tree, skills or changelog is refused', () => {
  for (const [change, want] of [
    [{ manifest: { name: 'myrmind' } }, /identifier/], [{ manifest: { version: '1.2.4' } }, /not 1\.2\.3/],
    [{ build: { commit: 'other' } }, /built from other/], [{ build: { dirty: true } }, /uncommitted/], [{ build: { skills: 'head' } }, /pinned/]
  ]) assert.match(inspect(unzipped(change), asked).join(), want)
  assert.match(inspect(unzipped(), { ...asked, changelog: '## 1.2.2\n' }).join(), /changelog/)
})

test('keys, settings of a machine and databases are not shipped', () => {
  for (const f of ['extension/engine/keys.env', 'extension/.env', 'extension/.myrmind/a', 'extension/engine/core.sqlite-wal', 'extension/conversations.json'])
    assert.match(inspect(unzipped({ extra: { [f]: 'x' } }), asked).join(), /must not be shipped/, f)
})

test('a published version is never published again, and another content under it is an error', () => {
  const same = unzipped(), other = unzipped({ extra: { 'extension/new.js': 'x' } })
  assert.deepEqual(differences(same, unzipped()), [])
  assert.deepEqual(differences(same, other), ['extension/new.js'])
  assert.equal(decide('1.2.3', ['1.2.3'], () => []), 'published')
  assert.throws(() => decide('1.2.3', ['1.2.3'], () => ['extension/new.js']), /another content/)
  assert.throws(() => decide('1.2.3', ['1.10.0'], () => []), /older/)
  assert.equal(decide('1.2.10', ['1.2.9', '0.4.1'], () => []), 'new')
})

const on = { enabled: true, firstVersion: '1.2.3' }
const pushed = { event: 'push', ref: 'refs/heads/dev', version: '1.2.4', previous: '1.2.3', settings: on }

test('a push publishes only an eligible new version of its branch', () => {
  assert.deepEqual(plan(pushed), { introduced: true, candidate: true, send: true, reason: 'new eligible version' })
  assert.equal(plan({ ...pushed, ref: 'refs/heads/main', version: '1.3.0' }).send, true)
  assert.equal(plan({ ...pushed, version: '1.2.3', previous: '1.2.2' }).send, true, 'the first eligible version itself')
  for (const [change, why] of [
    [{ version: '1.2.3' }, /no new version/], [{ version: '1.2.2' }, /no new version/],
    [{ version: '1.3.0' }, /from main/], [{ ref: 'refs/heads/main' }, /milestone versions only/],
    [{ settings: { enabled: true, firstVersion: null } }, /no first eligible version/],
    [{ settings: { enabled: true, firstVersion: '1.2.5' } }, /older than the first/],
    [{ ref: 'refs/heads/some-branch' }, /only dev and main/], [{ ref: 'refs/pull/1/merge', event: 'pull_request' }, /only dev and main/],
    [{ event: 'pull_request' }, /only dev and main/], [{ event: 'schedule' }, /only dev and main/]
  ]) {
    const out = plan({ ...pushed, ...change })
    assert.equal(out.candidate, false, JSON.stringify(change))
    assert.equal(out.send, false, JSON.stringify(change))
    assert.match(out.reason, why)
  }
  for (const version of ['1.2', '1.2.4-beta', '', undefined]) assert.throws(() => plan({ ...pushed, version }), /not a version/)
})

test('disabled publication sends nothing, automatically or by hand', () => {
  const settings = { enabled: false, firstVersion: '1.2.3' }
  assert.deepEqual(plan({ ...pushed, settings }), { introduced: true, candidate: true, send: false, reason: 'publication is disabled' })
  assert.equal(plan({ ...pushed, settings, event: 'workflow_dispatch', publishInput: true }).send, false)
  assert.equal(plan({ ...pushed, event: 'workflow_dispatch' }).send, false, 'a run by hand rehearses unless asked')
  assert.equal(plan({ ...pushed, event: 'workflow_dispatch', publishInput: true }).send, true)
})

test('settings that are not exactly a switch and a version are refused', () => {
  assert.deepEqual(readSettings('{"enabled":false,"firstVersion":null}'), { enabled: false, firstVersion: null })
  for (const text of ['', 'null', '{}', '{"enabled":"true","firstVersion":null}', '{"enabled":true}', '{"enabled":true,"firstVersion":"1.2"}', '{"enabled":true,"firstVersion":null,"force":true}'])
    assert.throws(() => readSettings(text), undefined, text)
})

// The activation and the first eligible version are decisions of the owner: a change of either changes this test too.
test('the committed settings enable publication from the first eligible version: nothing older is sent, and it only as a new version of dev', () => {
  const settings = readSettings(readFileSync(new URL('../../.github/publication.json', import.meta.url), 'utf8'))
  assert.deepEqual(settings, { enabled: true, firstVersion: '0.6.16' })
  const merge = (previous, version) => plan({ event: 'push', ref: 'refs/heads/dev', previous, version, settings })
  assert.equal(merge('0.6.15', '0.6.15').send, false, 'the activation itself publishes nothing')
  assert.equal(merge('0.6.14', '0.6.15').send, false, 'older than the first eligible version')
  assert.equal(merge('0.6.15', '0.6.16').send, true)
  assert.equal(merge('0.6.16', '0.6.16').send, false)
})

test('the plan reads the branch as it was before the push, and decides nothing when it can not', () => {
  const dir = mkdtempSync(join(tmpdir(), 'plan-'))
  const git = (...args) => { const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: dir, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim() }
  const commit = version => { writeFileSync(join(dir, 'vscode/package.json'), JSON.stringify({ version })); git('add', '-A'); git('commit', '-qm', version, '--allow-empty'); return git('rev-parse', 'HEAD') }
  mkdirSync(join(dir, 'vscode')); mkdirSync(join(dir, '.github'))
  writeFileSync(join(dir, '.github/publication.json'), JSON.stringify(on))
  git('init', '-q')
  const before = commit('1.2.3'); commit('1.2.4'); commit('1.2.4')
  const run = env => {
    const output = join(mkdtempSync(join(tmpdir(), 'out-')), 'o')
    const r = spawnSync(process.execPath, [fileURLToPath(new URL('../publication-plan.mjs', import.meta.url))], { cwd: dir, encoding: 'utf8', env: { ...process.env, GITHUB_REF: 'refs/heads/dev', GITHUB_EVENT_NAME: 'push', GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: '', ...env } })
    return { status: r.status, out: r.status === 0 ? readFileSync(output, 'utf8') : r.stderr }
  }
  assert.match(run({ PUSH_BEFORE: before }).out, /version=1\.2\.4\nintroduced=true\ncandidate=true\nsend=true/, 'the version came before the head commit of the push')
  assert.match(run({ GITHUB_EVENT_NAME: 'pull_request' }).out, /introduced=false\ncandidate=false\nsend=false/)
  for (const PUSH_BEFORE of ['', '0'.repeat(40), 'f'.repeat(40)]) assert.notEqual(run({ PUSH_BEFORE }).status, 0, PUSH_BEFORE)
})

const workflow = name => readFileSync(new URL(`../../.github/workflows/${name}.yml`, import.meta.url), 'utf8')
const job = (text, name) => {
  const body = text.match(new RegExp(`^  ${name}:\\s*\\n([\\s\\S]*?)(?=^  [\\w-]+:|$(?![\\s\\S]))`, 'm'))?.[1]
  assert.ok(body, `workflow has job ${name}`)
  return body
}

test('one VSIX build feeds the three mandatory installed-extension recipes', () => {
  const checks = workflow('test'), publication = workflow('publish'), recipe = job(checks, 'test')
  assert.equal((`${checks}\n${publication}`.match(/scripts\/package-marketplace\.sh/g) ?? []).length, 1)
  assert.match(job(checks, 'package'), /scripts\/package-marketplace\.sh/)
  const systems = recipe.match(/\bos:\s*\[([^\]]+)\]/)?.[1].split(',').map(s => s.trim()).sort()
  assert.deepEqual(systems, ['macos-latest', 'ubuntu-latest', 'windows-latest'])
  assert.match(recipe, /needs:\s*package/)
  assert.match(recipe, /fail-fast:\s*false/)
  assert.match(recipe, /runs-on:\s*\$\{\{\s*matrix\.os\s*\}\}/)
  assert.match(recipe, /actions\/download-artifact@/)
  assert.match(recipe, /name:\s*vsix\b/)
  assert.match(recipe, /node\s+scripts\/acceptance\/run\.mjs\s+dist\/\*\.vsix/)
  assert.doesNotMatch(recipe, /continue-on-error:\s*true/)
  assert.match(recipe, /name:\s*acceptance-\$\{\{\s*runner\.os\s*\}\}/)
})

test('dry-run rejects every incomplete prerequisite, including skipped and cancelled jobs', () => {
  const dryRun = job(workflow('test'), 'publication-dry-run')
  const dependencies = dryRun.match(/needs:\s*\[([^\]]+)\]/)?.[1].split(',').map(s => s.trim()).sort()
  assert.deepEqual(dependencies, ['core', 'package', 'test'])
  assert.match(dryRun, /if:\s*always\(\)/)
  for (const [variable, required] of [['PACKAGE', 'package'], ['RECIPE', 'test'], ['CORE', 'core']])
    assert.match(dryRun, new RegExp(`${variable}:\\s*\\$\\{\\{\\s*needs\\.${required}\\.result\\s*\\}\\}`))
  const guard = dryRun.match(/run:\s*(test[^\n]+)/)?.[1]
  assert.ok(guard, 'the dry-run has an explicit shell success guard')
  const passed = { PACKAGE: 'success', RECIPE: 'success', CORE: 'success' }
  const evaluate = env => spawnSync('bash', ['-c', guard], { env: { ...process.env, ...env } }).status
  assert.equal(evaluate(passed), 0)
  for (const variable of Object.keys(passed))
    for (const status of ['failure', 'skipped', 'cancelled', ''])
      assert.notEqual(evaluate({ ...passed, [variable]: status }), 0, `${variable}=${status} must block`)
})

test('both decisions consume acceptance reports and only the validated artifact can be published', () => {
  for (const body of [job(workflow('test'), 'publication-dry-run'), job(workflow('publish'), 'verify')]) {
    assert.match(body, /pattern:\s*acceptance-\*/)
    assert.match(body, /path:\s*acceptance-reports\b/)
    assert.match(body, /scripts\/publication\.mjs\s+dist\s+"\$VERSION"\s+"\$GITHUB_SHA"\s+acceptance-reports/)
  }
  const publication = workflow('publish')
  assert.match(job(publication, 'checks'), /uses:\s*\.\/\.github\/workflows\/test\.yml/)
  assert.match(job(publication, 'verify'), /needs:\s*\[plan, checks\]/)
  const send = job(publication, 'publish')
  assert.match(send, /needs:\s*\[plan, checks, verify\]/)
  // No status function: GitHub then requires every job before it to have succeeded.
  assert.match(send, /if:\s*needs\.plan\.outputs\.send\s*==\s*'true'\s*&&\s*needs\.verify\.outputs\.state\s*==\s*'new'\n/)
  assert.match(send, /group:\s*marketplace-publish\n\s*cancel-in-progress:\s*false/)
  assert.match(send, /id:\s*recheck[\s\S]+if:\s*steps\.recheck\.outputs\.state\s*==\s*'new'[\s\S]+vsce publish/)
  assert.match(send, /needs\.verify\.outputs\.sha256/)
  assert.match(send, /sha256sum\s+-c/)
  assert.match(send, /vsce publish --oidc --packagePath/)
  assert.doesNotMatch(workflow('test'), /id-token:\s*write|vsce publish/)
})

test('dev and main are checked by the publication workflow, once, and only its sending job may ask for a token', () => {
  const publication = workflow('publish'), checks = workflow('test')
  assert.match(publication, /^on:\n  push:\n    branches: \[dev, main\]\n  workflow_dispatch:/m)
  assert.doesNotMatch(checks, /^  push:/m, 'a second run on push would build a second VSIX')
  assert.doesNotMatch(publication, /^  (pull_request|schedule|release|workflow_run):/m)
  assert.match(publication, /type: boolean\n        default: false/)
  assert.equal(publication.match(/id-token: write/g).length, 1)
  assert.match(job(publication, 'publish'), /id-token: write/)
  assert.doesNotMatch(job(publication, 'checks'), /needs:|if:/, 'the checks run on every push, whatever the plan says')
  assert.doesNotMatch(publication, /VSCE_PAT|--pat|--skip-duplicate|git tag|continue-on-error|always\(\)/)
})
