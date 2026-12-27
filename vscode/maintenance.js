// What the person does from the command palette, not from the page: delete a backup marked at risk (issue #130), set aside a
// login copy an older version left (issue #131). And, at start, taking back the logins an interrupted call left lent.
// The engine does the work; this file asks and tells. No content of a file or of a login passes through here.
const vscode = require('vscode')

function create({ engine, folder, ask }) {
  const request = ask ?? (body => {
    const { call, findNode, setting } = require('./engine')
    return call(findNode(setting(vscode, 'node')), engine(), body).done
  })
  const log = vscode.window.createOutputChannel?.('MYRMIND maintenance')
  const note = text => log?.appendLine(text)
  const fail = error => { note(String(error?.message ?? error)); vscode.window.showErrorMessage(`MYRMIND: ${error?.message ?? error}`) }
  const confirm = (text, button) => vscode.window.showWarningMessage(text, { modal: true }, button)

  async function recover() {
    try {
      const out = await request({ op: 'logins.recover' })
      for (const x of out.lost) note(`a renewed Claude login was not kept (${x.why})`)
      for (const x of out.pending) note(`a lent login is left until the next call: ${x}`)
      if (out.lost.length) vscode.window.showWarningMessage(`MYRMIND: a Claude login renewed during an interrupted call could not be kept (${out.lost[0].why}). The original login is unchanged; sign in again if calls fail.`)
    } catch (e) { note(`login recovery: ${e.message}`) }   // without Node.js or an engine there is nothing to do, and the view says why
  }

  async function deleteMarkedBackup() {
    try {
      const workspace = folder()
      if (!workspace) return void vscode.window.showInformationMessage('MYRMIND: open a project first.')
      const { backups } = await request({ op: 'backups.marked', workspace })
      if (!backups.length) return void vscode.window.showInformationMessage('MYRMIND: no backup is marked at risk. This does not mean that no backup holds a secret.')
      const chosen = await vscode.window.showQuickPick(backups.map(b => ({
        label: `${new Date(b.at).toLocaleString('en-GB')} — ${b.files.length} file(s)${b.unfinished ? ' (deletion not finished)' : ''}`,
        description: Object.keys(b.indicators).join(', '), detail: `${b.files.slice(0, 5).join(', ')}${b.files.length > 5 ? ', …' : ''}  ·  ${b.mission} / ${b.activation}`, backup: b,
      })), { title: 'Delete a backup marked at risk', placeHolder: 'One activation; nothing is deleted before you confirm' })
      if (!chosen) return
      const b = chosen.backup
      const text = `Delete the backup of this activation (${b.files.length} file(s)) and its risk index? It removes the possibility to undo ANY of the changes saved for this activation, not only those of the file that looks like a secret. This can not be reversed. The marking is by shape: it does not show that a secret is there.`
      if (await confirm(text, 'Delete backup') !== 'Delete backup') return
      await request({ op: 'backups.delete', workspace, mission: b.mission, activation: b.activation })
      note(`backup deleted: ${b.mission} / ${b.activation}`)
      vscode.window.showInformationMessage('MYRMIND: the backup of this activation was deleted.')
    } catch (e) { fail(e) }
  }

  async function setAsideLogin() {
    try {
      const { copies } = await request({ op: 'logins.legacy' })
      if (!copies.length) return void vscode.window.showInformationMessage('MYRMIND: no login copy of an older version was found.')
      const chosen = await vscode.window.showQuickPick(copies.map(c => ({ label: c.agent, description: `changed ${new Date(c.modified).toLocaleString('en-GB')} · ${c.size} bytes`, detail: `project ${c.project}`, copy: c })),
        { title: 'Set aside an old Claude login copy', placeHolder: 'The content is never shown; nothing is deleted' })
      if (!chosen) return
      const text = 'Set this login copy aside? It is saved in a private folder of MYRMIND, then removed from the client folder; it is not deleted. Do it while no mission is running. If Claude calls then fail to sign in, sign in again from the MYRMIND settings.'
      if (await confirm(text, 'Set aside') !== 'Set aside') return
      const { to } = await request({ op: 'logins.setAside', id: chosen.copy.id })
      note(`login copy set aside: ${chosen.copy.id} -> ${to}`)
      vscode.window.showInformationMessage(`MYRMIND: the copy was set aside in ${to}`)
    } catch (e) { fail(e) }
  }

  return { recover, deleteMarkedBackup, setAsideLogin }
}

module.exports = { create }
