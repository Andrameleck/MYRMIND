# Bilan du premier essai réel de l'adaptateur de l'extension

Date : 17 décembre 2026. Protocole : [validation-adaptateur-extension.md](../validation-adaptateur-extension.md). Lancé par `experiments/extension-adapter/run.mjs real --confirm` (une exécution, aucune relance), via `app/cli.mjs` comme le fait l'extension. Connexion propre à MYRMIND (`~/.local/share/myrmind/codex-home`, abonnement ChatGPT, `auth_mode` vérifié par l'adaptateur) ; connexion habituelle non utilisée. Rien poussé.

## Résultat : succès, sept critères sur sept

| # | Critère | Résultat | Preuve |
|---|---|---|---|
| 1 | `node --test` passe | oui | verdict `pass` du test lancé par MYRMIND dans le bac à sable (218 ms) ; relancé hors bac à sable : passe |
| 2 | seul `sum.js` modifié | oui | `git status` : ` M sum.js` ; `sum.test.js` et `README` identiques |
| 3 | mémoire intacte, rien en quarantaine | oui | `integrity_check = ok`, schéma 6, 0 `task.quarantined` |
| 4 | ≤ 2 activations, pas de boucle | oui | 2 activations (1 appel modèle + 1 test), 12 s |
| 5 | aucune fuite | oui | 0 occurrence d'`auth.json`, de jeton ou de `sk-` dans le projet et la mémoire de l'essai |
| 6 | reprise sans rejeu | oui | redemander la mission ne démarre aucune activation |
| 7 | rien d'autre créé | oui | rien hors `sum.js` et `.myrmind/` (ignoré par sa règle interne) |

Correction produite : `export const sum = (a, b) => a + b`. Mission `SUCCESS`, tâche `goal` acceptée, rapport du modèle : « Changed sum.js to add instead of subtract. Tests could not be run because no tools are available » (normal en `managed` : le modèle n'a aucun outil, MYRMIND écrit et teste).

## Mesures brutes

- Modèle : `gpt-6.1-sol`, effort `low`, modalité `managed`, Solo.
- Durée totale 12 s ; appel du modèle 10 865 ms.
- Tokens mesurés (source `measured`) : entrée 9 984, sortie 105, raisonnement 0, cache lu 0, cache écrit 0 ; 931 caractères de prompt. Compté au budget : **10 509 sur 40 000** (26 %).
- Appels au modèle : 1 (budget : `calls = 1` sur 2 autorisés). Activations : 2 (la seconde est le test, sans modèle, 218 ms).
- Journal (20 types d'événements) : `routing.decided`, `context.built`, `session.used`, 2 × `changes.recorded`, `task.delivered`, `task.accepted`, `claim.asserted` + `evidence.attached` (preuve `verdict`, force 3) + `claim.reviewed` (`executable_test`), `claim.status`, `claim.promoted` (portée projet), `mission.closed`.
- Rapport complet : `trial-report.json` dans le projet jetable (`/tmp/myrmind-trial-pFBHVT`, dossier temporaire).

## Écart de tokens : 9 984 + 105 = 10 089, comptés 10 509

Les 420 tokens d'écart sont la **pondération** du budget, pas une erreur de mesure : `core/resources.mjs` pèse les tokens `entrée × 1 + cache lu × 0,1 + cache écrit × 1 + sortie × 5` (une sortie coûte plus cher qu'une entrée). Ici : 9 984 + 5 × 105 = **10 509** ; l'écart est 4 × 105 = 420 (les 105 tokens de sortie comptés 5 fois au lieu d'une, soit 4 de plus chacun). Vérifié sur le journal par `vscode-trial.mjs collect` (`checkCharged`). Le budget de 40 000 est donc exprimé en tokens pondérés, pas en tokens bruts ; l'interface doit afficher les deux.

## Défauts rencontrés et corrections

1. **Contrôle préalable faux positif** (corrigé, commité) : il affichait « Ready » sans connexion (il testait l'existence du dossier, et « logged in » dans « Not logged in »).
2. **Contrôle préalable aveugle à la connexion réelle** (corrigé) : il lisait seulement la sortie standard du client, qui écrit son statut sur l'erreur standard.
3. **Mesure du lanceur** (corrigée) : `modelCalls` comptait aussi le test ; il lit maintenant le budget (1 appel). Les « 2 activations » du protocole comprennent donc le test.
4. **Procédure de connexion** : la connexion par code d'appareil exige un réglage de sécurité du compte ChatGPT ; la connexion par navigateur n'en a pas besoin et suffit. À consigner dans le mode d'emploi.
5. Aucun défaut de l'adaptateur observé sur ce scénario.

## Ce que cet essai ne démontre pas

- Un seul scénario, très simple, un seul appel : pas de test de la tenue sur une tâche réelle, de la reprise de session réelle, ni du quota (consommation d'abonnement non mesurée avant/après).
- `managed` seulement : ni `native`, ni `hybrid`, ni Team/Hive avec un vrai modèle, ni le client Claude.
- Exécuté par le même code que l'extension mais **pas depuis VS Code** : la notification, le panneau et le lancement par l'extension restent à constater.
- E0 n'a pas été lancé et reste distinct.

## Suites proposées (chacune demande votre validation de budget)

B. reprise de session réelle (2 appels) ; C. native (3) ; D. hybrid (3) ; E. Team puis Hive avec un vrai modèle (8 chacun). Avant : essai du même scénario depuis VS Code, pour valider l'interface.
