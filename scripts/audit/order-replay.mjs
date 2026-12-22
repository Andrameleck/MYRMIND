// Étape 0 du protocole #31, volet #28 : rejeu de l'ordre des blocs sur le code livré d'un vrai run du banc, avec un faux client (AUCUN appel réel, aucun fournisseur).
// Mêmes appels, dans les trois modes : `off`, `observe` et `on`. Trois choses sont lues :
//   1. l'équivalence : `observe` envoie, octet pour octet, le texte de `off` ;
//   2. le préfixe commun avec l'appel précédent de la même tâche, en ordre historique (`off`) et en ordre stable (`on`), en caractères ;
//   3. l'exactitude de la prévision : le préfixe que `observe` prédit est celui que `on` obtient.
// Usage : node scripts/audit/order-replay.mjs [dossier-du-projet-livré]   (le projet est copié ; rien n'est écrit dans le dossier d'origine)
import '../ci/core/isolate.mjs'
import { cpSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createAgentAdapter, listing } from '../../adapters/agent.mjs'
import { fakeBackend } from '../../adapters/backends/fake.mjs'
import { authorise } from '../ci/core/home.mjs'

const src = process.argv[2] ?? '/mnt/DATAPOCALYPSE/git/MYRMIND-BENCH/results/palier1/runs/palier1-A-hydrosim-base-hive-r1/delivered'
const empty = { read: [], files: [], summary: 'done', lesson: '', blocked: '', tasks: [] }

/** Les appels d'une même tâche, tels qu'une réparation les enchaîne : la révision change, un fichier change, l'action change. */
const SEQUENCES = {
  'produire puis réparer deux fois': [['produce', 1], ['repair', 2], ['repair', 3]],
  'produire, vérifier, réparer, vérifier': [['produce', 1], ['verify', 1], ['repair', 2], ['verify', 2]],
  'produire, répondre à un pair, réparer': [['produce', 1], ['reply', 1], ['repair', 2]],
}

async function run(mode, calls) {
  const dir = mkdtempSync(join(tmpdir(), 'order-replay-'))
  cpSync(src, dir, { recursive: true }); authorise(dir)
  const names = listing(dir)
  const prompts = []
  const client = fakeBackend({ answer: ({ prompt }) => { prompts.push(prompt.split(dir).join('<workspace>')); return empty } })
  const adapter = createAgentAdapter({ workspace: dir, backends: { x: client } })
  const out = []
  for (const [i, [action, revision]] of calls.entries()) {
    // Ce qu'une réparation change : un fichier du projet (le même dans les trois modes).
    if (i > 0 && action !== 'verify' && action !== 'reply') { const f = join(dir, names[i % names.length]); writeFileSync(f, `${readFileSync(f, 'utf8')}\n// revision ${revision}\n`) }
    const sections = [['objective', 'Objective: build HydroSim'], ['task', `Task goal (revision ${revision}): build`], ...action === 'reply' ? [['messages', 'Messages to you:\n- peer-2 REQUEST: when will you be done?']] : []]
    adapter.start({ activation: `r-${i}`, agent: 'peer-1', kind: 'cognitive', model: 'x', action, task: 'goal', revision, brief: 'You are peer-1.', thread: 'th', writeSet: names, configuration: { group: 'x', modality: 'managed' },
      prompt: sections.map(([, t]) => t).join('\n\n'), promptParts: sections.map(([n, t]) => ({ name: n, chars: t.length })), contextOrder: mode })
    let done = null
    while (!done) done = await adapter.next(Date.now() + 5000)
    out.push({ action, revision, prompt: prompts.at(-1), order: done.usage.order })
  }
  return out
}

console.log(`projet : ${src}`)
const files = listing(src), bytes = files.reduce((n, f) => n + statSync(join(src, f)).size, 0)
console.log(`${files.length} fichiers, ${bytes} octets\n`)
let equal = 0, total = 0, exact = 0, predictions = 0
for (const [label, calls] of Object.entries(SEQUENCES)) {
  const [off, observe, on] = [await run('off', calls), await run('observe', calls), await run('on', calls)]
  console.log(`## ${label}`)
  console.log('appel | caractères | préfixe commun avec l\'appel précédent : historique (off) -> stable (on) | prévision d\'observe exacte')
  calls.forEach(([action, revision], i) => {
    total++; if (off[i].prompt === observe[i].prompt) equal++
    const o = observe[i].order?.prefix, n = on[i].order?.prefix
    let line = `${i + 1} ${action} rév. ${revision} | ${off[i].prompt.length} | `
    if (o && n) { predictions++; // `off` ne mesure rien : on compare observe à on
      const same = o.stable === n.stable && o.historical === n.historical; if (same) exact++; line += `${o.historical} -> ${n.stable} | ${same ? 'oui' : 'NON'}` } else line += 'premier appel de la tâche'
    console.log(line)
  })
  console.log()
}
console.log(`équivalence off/observe : ${equal}/${total} appels identiques octet pour octet`)
console.log(`prévision d'observe égale à ce que on obtient : ${exact}/${predictions}`)
console.log('Limite : séquences synthétiques sur du code réel (les refus et les messages réels des runs ne sont pas dans les journaux) ; le préfixe est en caractères, pas en jetons, et ne dit rien du cache d\'un fournisseur.')
