// What a publication refuses (scripts/publication.mjs), and that nothing but a person starts one. No network.
// Run: node --test scripts/ci/test-publication.mjs
import './core/isolate.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { ACCEPTANCE_CHECKS, ACCEPTANCE_PLATFORMS, decide, differences, inspect, readAcceptance, validateAcceptance } from '../publication.mjs'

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

test('publication starts by hand only, tries by default, and only its last job may ask for a token', () => {
  const yml = readFileSync(new URL('../../.github/workflows/publish.yml', import.meta.url), 'utf8')
  assert.match(yml, /^on:\n  workflow_dispatch:\n    inputs:/m)
  assert.doesNotMatch(yml, /^  (push|pull_request|schedule|release|workflow_run):/m)
  assert.match(yml, /type: boolean\n        default: false/)
  assert.equal(yml.match(/id-token: write/g).length, 1)
  assert.ok(yml.indexOf('id-token: write') > yml.indexOf('\n  publish:\n'))
  assert.doesNotMatch(yml, /VSCE_PAT|--pat|--skip-duplicate|git tag/)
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
  assert.match(job(publication, 'verify'), /needs:\s*checks/)
  const send = job(publication, 'publish')
  assert.match(send, /needs:\s*verify/)
  assert.match(send, /if:\s*inputs\.publish\s*&&\s*needs\.verify\.outputs\.state\s*==\s*'new'/)
  assert.match(send, /needs\.verify\.outputs\.sha256/)
  assert.match(send, /sha256sum\s+-c/)
  assert.match(send, /vsce publish --oidc --packagePath/)
  assert.doesNotMatch(workflow('test'), /id-token:\s*write|vsce publish/)
})
