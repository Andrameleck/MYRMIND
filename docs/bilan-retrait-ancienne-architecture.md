# Bilan : retrait de l'ancienne architecture, socle unique

Date : 17 décembre 2026. Extension **0.3.65**. Point de restauration : tag `restore/legacy-architecture-2026-12-17`
(l'ancienne architecture complète y est récupérable : `git checkout restore/legacy-architecture-2026-12-17`).
Rien n'a été poussé ni publié. Aucun appel de modèle n'a été fait pendant ce chantier.

## 1. Ce qui a été fait

Commits locaux distincts, dans l'ordre : audit (`776118d`) → matrice de parité (`1dda534`) → clés, configuration, migration
(`41748c0`) → quotas (`0da1ee9`) → compétences (`8b96e15`) → conversations, suite, steer, historique (`88a521c`) → pièces
jointes → profils d'agents → porte de service du panneau (`5f0c626`) → vue unifiée et extension sur le moteur unique
(`efb9474`) → retrait de l'ancienne architecture (`403a4fc`) → ce bilan.

## 2. Ce qui a été retiré (du code actif, pas des données de l'utilisateur)

| Composant | Fichiers | Lignes |
|---|---|---|
| Ancien moteur : `forum/` (serveur MCP, ruche, limites, verrous), `lib/` (config, dsh, quotas, compétences, efforts, clés), `plugins/` (adaptateurs dsh), `dsh/` (politiques), `config/` (exemple) | 43 | 3 708 |
| Ancienne extension : `session.js`, `solo.js`, `setup.js` (installation de dsh), `media/mission.html`, ancienne `main.js` (1 080 l.) | 5 | 2 121 |
| Scripts de l'ancien moteur : `dsh.sh`, `setup-profile`, `install-agent-tools`, `smoke-test`, `import-zoo` | 7 | 206 |
| Tests de l'ancien moteur : `test-hive`, `test-limits`, `test-solo`, `test-extension.js` | 4 | 372 |
| Dépendances : `@deepseek-ai/dsh` (759 paquets dans le verrou), `pnpm` | 2 | — |
| Réglage `curia.experimental.newCore` et commande « Experimental mission » | — | — |

Bilan global depuis le tag : 103 fichiers modifiés, **+2 464 / −18 342 lignes** (docs comprises).

## 3. Ce qui a été transféré (sans abandon de fonction)

Voir la matrice `docs/matrice-parite.md` (18 lignes, toutes ✔ ; les écarts assumés y sont listés) : quatre modes, connaissances et
wiki, pièces jointes, compétences (quatre modes), suite de conversation, steer, historique, fournisseurs/modèles, clés,
quotas, profils d'agents, permissions, export PDF du wiki, vue unifiée, installation assistée, commande unique, consommation,
politique de l'orchestrateur et « code minimal ».

## 4. Architecture finale

Un moteur : `core/` (28 f. / 2 593 l.) + `strategies/` (13 / 994) + `adapters/` (9 / 705) + `app/` (17 / 1 708) + `sim/` (3 / 152)
= **70 fichiers / 6 152 lignes**, sans dépendance. Extension : `vscode/` 18 fichiers (dont logo, polices) ; code : `extension.js` 43 l.,
`panel.js` 220 l., `engine.js` 59 l., `memory.js`, `wikiexport.js`, vue `media/main.js` 346 l. + `index.html` 66 l. + `main.css` 256 l. (512 avant).
Plus d'`engine/` de l'ancien moteur dans le VSIX.

| Mesure | Avant (0.3.64) | Après (0.3.65) |
|---|---|---|
| VSIX Marketplace (moteur embarqué) | 706 KB / 210 fichiers (dont 186 d'ancien moteur) | **616 KB / 213 fichiers** (moteur unique + 27 compétences) |
| VSIX d'installation locale | — | 257 KB / 21 fichiers (le moteur est le dépôt, `root.txt`) |
| Dépendances d'exécution | dsh (npm global) + Node ≥ 20 | **aucune** ; Node ≥ 22.13 |
| Fichiers suivis par Git | 243 | 190 |

Le paquet Marketplace a été reconstruit à la main dans le dossier de travail (mêmes étapes que `scripts/package-marketplace.sh`,
que je n'ai pas lancé), puis vérifié par `scripts/ci/test-package.mjs` : aucun dossier de l'ancien moteur, une seule commande,
aucun réglage expérimental, et le moteur du paquet répond.

## 5. Tests

`tsc` (typage JSDoc) propre. **162 tests, 0 échec** (18 fichiers `node --test`) : contrats 10, cœur 15, ruche 7, invariants 7,
connaissances 15, mémoire/consentement 5, mission 4, modalités 8, organisation 13, registre 6, exécution 10, simulateur 10,
stockage 23, équipe 7, **extension 4** (processus de mission, suite de conversation + pièce jointe jusqu'au modèle, vue avec faux
`vscode` : consentement, configuration, élargissement de permission refusé sans confirmation, historique, pièces jointes),
**configuration/compétences/profils/quotas/limites/session perdue 12**, **conversations/pièces jointes/porte de service 6**.
Les tests de l'ancien moteur n'ont pas été portés tels quels : leur intention est couverte ainsi — ruche/équipe par les tests du
cœur et du simulateur ; limites de quota par `isLimit` (+ aucun relais automatique) ; session perdue reprise une fois (testé) ;
consentement mémoire par `test-memory-modes` (5 des 10 cas gardés ; les cas de scratch/forum/wiki sont couverts par `test-storage`).

## 6. Données de l'utilisateur : rien supprimé

`config/providers.json`, `dsh/orchestrator.md`, `.scratch/`, `.forum/`, `.myrmind/wiki`, `~/.config/curia/keys.env` et les
compétences de l'utilisateur sont intacts (fichiers ignorés par Git, non touchés). Migration à la première ouverture : l'ancienne
configuration est **lue** et copiée dans `~/.config/curia/config.json` (jamais écrasée si elle existe) ; l'ancien historique de
VS Code est copié dans le registre du projet, en lecture seule, et reste dans VS Code ; les clés et compétences sont utilisées
telles quelles. Une connexion « habituelle » (`~/.codex`, `~/.claude`) n'est jamais adoptée sans accord explicite.

## 7. Permissions

Correspondance restrictive (voir la matrice) ; un niveau inconnu vaut `project` ; **tout élargissement demande une confirmation
modale à chaque fois** (testé) ; jamais d'élargissement silencieux. Divergence documentée : les anciens niveaux étaient plus larges.

## 8. Limites et ce qui n'est pas vérifié

- **La vue n'a pas été vue dans VS Code** : seul un faux `vscode` l'a exercée. Mise en page, glisser-déposer depuis l'explorateur,
  export PDF réel et lecture des quotas depuis la vue sont à constater lors du second essai réel (rechargez la fenêtre).
- Réglages renommés `curia.experimental.*` → `curia.*` (anciens noms encore lus). **Pour le second essai**, `curia.experimental.accesses`
  fonctionne toujours ; sinon utilisez Réglages (engrenage) → fournisseur Codex avec le dossier de connexion isolé.
- Pas de relais automatique d'un compte épuisé (écart voulu). Plus de journal `actions.jsonl`. Pas de liens de compétences dans les
  comptes des clients (le texte passe par le prompt). Protocoles API autres que chat/completions : conservés, non proposés.
- `cyber-breaker/` (jeu d'un ancien essai) et `experiments/` sont laissés tels quels, hors périmètre.
- `scripts/package-marketplace.sh` modifié (moteur réduit, sortie `MYRMIND_OUT`) mais **non exécuté**.

## 9. Vérifications demandées après validation (0.3.66)

1. **Journal** : l'onglet Resources donne par appel l'heure, l'agent, l'action, l'entrée, le cache, la sortie, le coût pondéré et la durée, avec un bouton de copie ; le journal d'événements du cœur est complet et rejouable.
2. **Compétences** : injectées seulement si leur nom ou leur objet recoupe la demande (6 au plus, les vôtres avec leur description) ; sans recoupement, zéro octet ajouté. Le texte reste lisible à la demande.
3. **Repli** : une limite atteinte marque l'accès comme épuisé ; le routage peut en choisir un autre déjà déclaré et admissible, jamais sous la politique `fixed`, jamais hors de vos accès ni de vos permissions ; sinon arrêt avec la raison. Journalisé et testé.
4. **Politique d'orchestration** : règles utiles reprises dans les prompts (voir la matrice) ; la proposition d'équipe soumise à approbation n'est pas reprise.
5. **Packaging** : `scripts/package-marketplace.sh` exécuté (sortie en dossier de travail, rien publié) : paquet de 213 fichiers / 601 Ko, vérifié par `test-package.mjs`, aucune référence à l'ancien moteur. Défaut trouvé et corrigé : le nettoyage final ne retirait pas `vscode/engine` (chemin relatif après `cd`).
