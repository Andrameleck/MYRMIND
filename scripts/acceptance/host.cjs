// Executed inside a REAL VS Code extension host by @vscode/test-electron.
// The development extension is only a driver. The target must be an installed VSIX.
console.log('acceptance: loading test host module')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const vscode = require('vscode')
const { openWebview, diagnose } = require('./cdp.cjs')
const root = process.env.ACCEPTANCE_ROOT
const phase = process.env.ACCEPTANCE_PHASE
const d = n => path.join(root, n)
const sleep = ms => new Promise(r => setTimeout(r, ms))
async function until(fn, label, timeout = 60000) {
  const deadline = Date.now() + timeout
  let last
  while (Date.now() < deadline) {
    try { last = await fn(); if (last) return last } catch (e) { last = e.message }
    await sleep(200)
  }
  throw new Error(`${label}: timeout; last=${JSON.stringify(last)}`)
}
exports.run = async function () {
  console.log(`acceptance: test host entered ${phase} phase`)
  const checks = {}
  let frame
  const watchdog = setTimeout(() => { console.error('acceptance host timed out'); process.exit(1) }, 240000)
  try {
    const ext = vscode.extensions.getExtension('andrameleck.curia')
    assert.ok(ext, 'installed target extension is discoverable')
    const installedRoot = fs.realpathSync.native(d('extensions'))
    const installedPath = fs.realpathSync.native(ext.extensionPath)
    const relative = path.relative(installedRoot, installedPath)
    assert.ok(relative && !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`), `target came from ${ext.extensionPath}`)
    assert.equal(ext.packageJSON.version, process.env.ACCEPTANCE_VERSION)
    const engine = path.join(ext.extensionPath, 'engine')
    const build = JSON.parse(fs.readFileSync(path.join(engine, 'build.json'), 'utf8'))
    assert.equal(build.version, process.env.ACCEPTANCE_VERSION)
    assert.equal(build.commit, process.env.ACCEPTANCE_COMMIT)
    assert.equal(build.dirty, false)
    const door = require(path.join(ext.extensionPath, 'engine.js'))
    console.log('acceptance: locating external Node')
    const node = door.findNode(process.env.ACCEPTANCE_NODE)
    const workspace = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath
    assert.ok(workspace, 'disposable project is open')
    assert.equal(path.relative(fs.realpathSync.native(d('workspace')), fs.realpathSync.native(workspace)), '', 'VS Code opened the disposable project')
    const ask = async request => {
      const call = door.call(node, engine, { workspace, ...request })
      let timer
      try {
        return await Promise.race([call.done, new Promise((_, reject) => {
          timer = setTimeout(() => { call.stop(); reject(new Error(`embedded engine timed out: ${request.op}`)) }, 30000)
        })])
      } finally { clearTimeout(timer) }
    }
    if (phase === 'mission') {
      console.log('acceptance: authorising disposable project storage')
      await ask({ op: 'storage', action: 'authorise', args: { choice: 'project' } })
      console.log('acceptance: saving fake provider configuration')
      await ask({ op: 'config.save', config: { version: 1, permissions: 'project', profile: 'autonomous',
        orchestrator: { agent: 'fixture', mode: 'agent', modality: 'managed', routing: 'fixed', effort: 'low' },
        providers: [{ id: 'local', type: 'openai', baseURL: `http://127.0.0.1:${process.env.ACCEPTANCE_PROVIDER_PORT}/v1` },
          // A Claude subscription configured by an earlier version (closed, #61), and an Anthropic API access: fake, never called.
          { id: 'old-sub', type: 'claude', configDir: d('fake-claude-login') },
          { id: 'claude-api', type: 'openai', api: 'anthropic-messages', baseURL: 'http://127.0.0.1:9', apiKeyEnv: 'ACCEPTANCE_NO_KEY' }],
        models: [{ id: 'fixture', provider: 'local', model: 'fake-model', cost: 'free' }, { id: 'old-sub-model', provider: 'old-sub', model: 'fake-claude' }] } })
    }
    console.log('acceptance: activating installed target')
    await ext.activate()
    assert.equal(ext.isActive, true)
    checks.activation = true
    console.log('acceptance: installed target activated and build identity verified')
    await vscode.commands.executeCommand('myrmind.open')
    await until(() => vscode.window.tabGroups.all.flatMap(g => g.tabs).some(t => t.label === 'MYRMIND' && t.input instanceof vscode.TabInputWebview), 'MYRMIND webview tab was opened')
    frame = await openWebview(process.env.ACCEPTANCE_CDP_PORT)
    await until(() => frame.evaluate(() => !!state.config?.agents?.length && !!state.folder), 'webview received bundled engine configuration')
    checks.panel = true
    checks.embeddedEngine = true
    console.log('acceptance: real panel rendered and received bundled engine configuration')
    if (phase === 'mission') {
      assert.equal((await ask({ op: 'config.get' })).config.orchestrator.modality, 'managed')
      await frame.evaluate(() => { const input = document.querySelector('#input'); input.value = 'make sum.sh add'; input.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#send').click() })
      // Solo without a shell check waits for the person's judgement on every OS.
      // Assert the persisted state: open mission, goal awaiting the person's review.
      // A file delivery alone is not a verified terminal SUCCESS.
      const missions = await until(async () => {
        const list = await ask({ op: 'list' })
        if (list.length !== 1) return false
        const shown = await ask({ op: 'show', mission: list[0].mission })
        if (shown.status !== null) fs.writeFileSync(path.join(process.env.ACCEPTANCE_DIAGNOSTICS, 'mission-state.json'), JSON.stringify(shown, null, 2))
        return shown.status !== null || shown.tasks.some(t => t.id === 'goal' && t.state === 'review') ? [shown] : false
      }, 'Managed mission goal awaits user review', 120000)
      assert.equal(missions[0].status, null, `unexpected mission outcome: ${JSON.stringify(missions[0])}`)
      assert.ok(missions[0].tasks.some(t => t.id === 'goal' && t.state === 'review'))
      assert.equal(fs.readFileSync(d('workspace/sum.sh'), 'utf8'), 'echo $(( $1 + $2 ))\n')
      // The text replaced must have been copied first (found wherever this platform keeps the project's data).
      const copies = ['workspace', 'data', 'home'].filter(n => fs.existsSync(d(n))).flatMap(n => fs.readdirSync(d(n), { recursive: true }).map(p => path.join(d(n), String(p))))
        .filter(p => p.split(path.sep).join('/').match(new RegExp(`/backup/${missions[0].mission}/[^/]+/sum\\.sh$`)))
      assert.equal(copies.length, 1, `one backup of sum.sh expected: ${copies.join(', ')}`)
      assert.equal(fs.readFileSync(copies[0], 'utf8'), 'echo $(( $1 - $2 ))\n')
      await until(() => frame.evaluate(() => !state.busy && !!document.querySelector('#chat')?.innerText.includes('sum.sh')), 'delivery visible in webview')
      const history = await ask({ op: 'conversations.list' })
      assert.equal(history.length, 1)
      fs.writeFileSync(d('expected.json'), JSON.stringify({ mission: missions[0].mission, conversation: history[0].id,
        config: (await ask({ op: 'config.get' })).config, result: fs.readFileSync(d('workspace/sum.sh'), 'utf8') }))
      checks.managedMission = true
      console.log('acceptance: UI Managed mission delivered sum.sh; goal awaiting user review')
      // Exercise the shipped sandbox implementation, never a stand-in. No skip.
      const sandbox = await import(pathToFileURL(path.join(engine, 'adapters/sandbox.mjs')).href)
      if (process.platform === 'linux') {
        assert.equal(sandbox.confined(), true, 'Linux requires bubblewrap')
        const sentinel = d('host-only-sentinel')
        fs.writeFileSync(sentinel, 'not visible to the sandbox')
        const probe = await sandbox.run(sandbox.testsArgs(d('workspace'), ['/bin/sh', '-c',
          `test ! -e '${sentinel}' && test ! -e /home/runner && [ "$(sh sum.sh 2 3)" = 5 ] && printf CONFINED`]))
        assert.equal(probe.code, 0, `bubblewrap failed: ${probe.stderr}`)
        assert.equal(probe.stdout, 'CONFINED')
        assert.equal(fs.readFileSync(sentinel, 'utf8'), 'not visible to the sandbox')
      } else {
        assert.equal(sandbox.confined(), false)
        await assert.rejects(ask({ op: 'run', mode: 'agent', objective: 'a shell check must be refused',
          test: 'sh sum.sh 2 3', modality: 'managed' }), /tests run only inside the Linux sandbox \(bubblewrap\)/)
      }
      checks.confinement = true
      console.log('acceptance: required platform confinement behavior verified')
    } else {
      const expected = JSON.parse(fs.readFileSync(d('expected.json'), 'utf8'))
      assert.equal(fs.readFileSync(d('workspace/sum.sh'), 'utf8'), expected.result, 'result survived complete VS Code restart')
      const mission = await ask({ op: 'show', mission: expected.mission })
      assert.equal(mission.status, null)
      assert.ok(mission.tasks.some(t => t.id === 'goal' && t.state === 'review'))
      assert.equal(mission.mode, 'agent')
      const history = await ask({ op: 'conversations.list' })
      assert.ok(history.some(c => c.id === expected.conversation && c.missions.includes(expected.mission)))
      await frame.evaluate(() => document.querySelector('#histBtn').click())
      await until(() => frame.evaluate(() => document.querySelectorAll('article.hist').length), 'persisted conversation rendered in history')
      await frame.evaluate(() => { const cards = [...document.querySelectorAll('article.hist')].filter(c => c.innerText.includes('make sum.sh add')); if (cards.length !== 1) throw new Error('one persisted conversation expected'); cards[0].querySelectorAll('button')[1].click() })
      await until(() => frame.evaluate(id => state.session?.id === id && !!document.querySelector('#chat')?.innerText.includes('sum.sh'), expected.conversation), 'persisted result readable in real panel')
      checks.result = true
      checks.historyAfterReload = true
      assert.deepEqual((await ask({ op: 'config.get' })).config, expected.config)
      assert.equal(vscode.workspace.getConfiguration('myrmind').get('node'), process.env.ACCEPTANCE_NODE)
      await frame.evaluate(() => document.querySelector('[data-tab=settings]').click())
      await until(() => frame.evaluate(() => document.querySelector('#settings')?.innerText.includes('fixture') && document.querySelector('#settings')?.innerText.includes('local')), 'saved provider and model readable in settings')
      // The closed subscription is kept, refused and said so; the API access says it needs a key billed separately.
      const kept = await ask({ op: 'config.get' })
      assert.deepEqual(kept.skipped.map(s => s.id), ['old-sub-model'])
      assert.ok(!kept.accesses.some(a => a.backend === 'claude'))
      assert.equal((await ask({ op: 'quotas' })).find(q => q.id === 'old-sub').closed, true)
      await until(() => frame.evaluate(() => {
        for (const card of document.querySelectorAll('#providers details')) card.open = true
        const text = document.querySelector('#providers').innerText
        return text.includes('Claude through a subscription is not available') && text.includes('billed separately from a Claude subscription. This configuration') && text.includes('Claude through the API needs an Anthropic API key')
      }), 'the closed subscription and the API billing are said in settings')
      checks.settingsAfterReload = true
      console.log('acceptance: result, history and settings readable after complete VS Code restart')
    }
    fs.writeFileSync(d(`${phase}.json`), JSON.stringify({ status: 'passed', checks, vscodeVersion: vscode.version }))
  } catch (error) {
    if (frame) {
      const observed = await frame.evaluate(() => ({ folder: state.folder, busy: state.busy, text: document.body.innerText })).catch(e => ({ error: e.message }))
      fs.writeFileSync(path.join(process.env.ACCEPTANCE_DIAGNOSTICS, `observed-${phase}.json`), JSON.stringify(observed, null, 2))
    }
    await vscode.commands.executeCommand('notifications.showList').catch(() => {})
    await diagnose(process.env.ACCEPTANCE_CDP_PORT, process.env.ACCEPTANCE_DIAGNOSTICS, phase)
    throw error
  } finally {
    clearTimeout(watchdog)
    frame?.close()
  }
}
