// The memory of a project, for the whole extension: the four modes of the earlier engine and the new missions ask the same
// question once, keep the same answer and write in the same place. The decisions live in app/storage.mjs; this file only
// asks the person and forwards. Nothing is created in a project before the person has answered.
const vscode = require('vscode')

function create({ engine }) {
  const { call, findNode, setting } = require('./engine')
  const node = () => findNode(setting(vscode, 'node'))
  const action = (folder, op, args) => call(node(), engine(), { workspace: folder, op: 'storage', action: op, args }).done
  const askedLater = new Set()

  const wording = status => status.identity?.duplicateOf
    ? 'Ce dossier est une copie d’un projet qui a déjà une mémoire. Lui créer sa propre mémoire .myrmind/ ?'
    : status.legacy ? 'Un dossier .myrmind/ existe déjà dans ce projet (ancienne version). Continuer à l’utiliser ? Connaissances, historique et reprise.'
      : 'Créer .myrmind/ dans votre projet ? Connaissances, historique et reprise.'

  /** The memory of this project, asking once if no decision exists. Returns { mode, dir } or throws if there is none. */
  async function ensure(folder) {
    let status = await action(folder, 'status')
    const settled = status.choice === 'project' || status.choice === 'external' || (status.choice === 'later' && askedLater.has(folder))
    if (!settled) {
      askedLater.add(folder)
      const answer = await vscode.window.showInformationMessage(wording(status), 'Autoriser', 'Refuser', 'Plus tard')
      const choice = answer === 'Autoriser' ? 'project' : answer === 'Refuser' ? 'external' : 'later'
      status = await action(folder, 'authorise', { choice })
      // A refusal never deletes what was there, and never writes in it again: the person may have it copied outside.
      if (choice === 'external' && status.legacy && !status.legacy.copied) {
        const copy = await vscode.window.showInformationMessage('Copier les données existantes de .myrmind/ vers le stockage externe ? Rien n’est supprimé.', 'Copier', 'Non')
        if (copy === 'Copier') {
          const taken = await action(folder, 'adoptLegacy')
          status = taken.status
          if (taken.differences.length) vscode.window.showWarningMessage(`MYRMIND : reprise partielle, l’original reste dans .myrmind/. Diffèrent ou non repris : ${taken.differences.map(d => d.path).join(', ')}`)
        }
      }
    } else status = await action(folder, 'ensure')
    if (!status.location) throw new Error('Aucun emplacement autorisé pour la mémoire de ce projet.')
    known.set(folder, { mode: status.location.mode, dir: status.location.dir })
    return { mode: status.location.mode, dir: status.location.dir, status }
  }

  const known = new Map()
  /** Where the memory is, without asking anything: null when nothing is authorised yet. */
  async function where(folder) {
    const status = await action(folder, 'status')
    const found = status.location && (status.choice === 'project' || status.choice === 'external' || status.choice === 'later') ? { mode: status.location.mode, dir: status.location.dir } : null
    known.set(folder, found)
    return found
  }
  /** What was last seen, for the views that cannot wait; refresh() says whether it changed. */
  const cached = folder => known.get(folder) ?? null
  const refresh = async folder => { const before = JSON.stringify(cached(folder)); await where(folder).catch(() => null); return JSON.stringify(cached(folder)) !== before }

  return { ensure, where, action, cached, refresh }
}

module.exports = { create }
