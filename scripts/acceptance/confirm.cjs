// The permission dialog in a REAL VS Code window (#149). The extension-test host refuses to show dialogs, so VS Code is
// started normally, with the installed VSIX, and driven from outside through the DevTools protocol. Fake model only.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { spawn, spawnSync } = require('node:child_process')
const { connect, openWebview, diagnose } = require('./cdp.cjs')

const sleep = ms => new Promise(r => setTimeout(r, ms))
async function until(fn, label, timeout = 90000) {
  const deadline = Date.now() + timeout
  let last
  while (Date.now() < deadline) {
    try { last = await fn(); if (last) return last } catch (e) { last = e.message }
    await sleep(200)
  }
  throw new Error(`${label}: timeout; last=${JSON.stringify(last)}`)
}

/** @param {{executable: string, args: string[], env: object, port: number, file: string, diagnostics: string}} o */
exports.confirm = async function ({ executable, args, env, port, file, diagnostics }) {
  const before = fs.readFileSync(file, 'utf8')
  const child = spawn(executable, args, { env, stdio: 'inherit', detached: process.platform !== 'win32' })
  let page, frame
  try {
    const target = await until(async () => (await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(5000) })).json())
      .find(t => t.type === 'page' && t.url.startsWith('vscode-file:')), 'VS Code window')
    page = await connect(target.webSocketDebuggerUrl)
    const inPage = async expression => {
      for (const contextId of page.contexts) return (await page.send('Runtime.evaluate', { contextId, expression, returnByValue: true })).result?.value
    }
    await until(() => inPage("!!document.querySelector('.monaco-workbench')"), 'workbench')
    // The command is bound to a key in the disposable profile; pressed until the view is there (extensions load after the window).
    const press = async () => {
      for (const type of ['rawKeyDown', 'keyUp']) await page.send('Input.dispatchKeyEvent', { type, modifiers: 3, key: 'm', code: 'KeyM', windowsVirtualKeyCode: 77 })
    }
    await until(async () => {
      await press(); await sleep(1500)
      return (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).some(t => t.type === 'iframe' && /extensionId=andrameleck\.curia/i.test(t.url))
    }, 'MYRMIND view')
    frame = await openWebview(port)
    await until(() => frame.evaluate(() => state.profile === 'confirm' && !state.busy && !!state.config?.agents?.length), 'the view shows the profile "ask"')

    const send = text => frame.evaluate(value => { const input = document.querySelector('#input'); input.value = value; input.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#send').click() }, text)
    const dialog = () => until(() => inPage("document.querySelector('.monaco-dialog-box')?.innerText"), 'permission dialog')
    const answer = label => until(() => inPage(`(() => { const b = [...document.querySelectorAll('.monaco-dialog-box .monaco-button')].find(b => b.textContent.trim() === ${JSON.stringify(label)}); if (b) b.click(); return !!b })()`), `button ${label}`)
    const over = () => until(() => frame.evaluate(() => !state.busy), 'the mission is over')

    await send('make sum.sh add')
    const asked = await dialog()
    assert.match(asked, /MYRMIND asks to change sum\.sh/)
    assert.equal(fs.readFileSync(file, 'utf8'), before, 'nothing is written while the dialog is open')
    await answer('Cancel')
    await over()
    assert.equal(fs.readFileSync(file, 'utf8'), before, 'a refusal writes nothing')
    console.log('acceptance: dialog shown, refused, nothing written')

    await send('make sum.sh add, once more')
    assert.match(await dialog(), /MYRMIND asks to change sum\.sh/)
    assert.equal(fs.readFileSync(file, 'utf8'), before)
    await answer('Allow')
    await until(() => fs.readFileSync(file, 'utf8') !== before, 'the change agreed to is written')
    assert.equal(fs.readFileSync(file, 'utf8'), 'echo $(( $1 + $2 ))\n')
    await over()
    console.log('acceptance: dialog shown, allowed, change written')
  } catch (error) {
    await diagnose(port, diagnostics, 'confirm').catch(console.error)
    throw error
  } finally {
    frame?.close(); page?.close()
    // Only the process tree started here is ended.
    if (child.exitCode === null) {
      if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'])
      else try { process.kill(-child.pid, 'SIGKILL') } catch {}
    }
    await sleep(1000)
  }
}
