# Premier essai réel de l'adaptateur de l'extension (distinct de E0)

E0 valide l'adaptateur de l'expérience (`experiments/codex-solo/`). Son succès **ne valide pas** l'adaptateur de l'extension (`adapters/agent.mjs` + `adapters/backends/*`, lancé par `app/cli.mjs` depuis VS Code) : c'est un autre code. Fonctionnalités gelées : on stabilise et on valide. **Rien ici n'est lancé** ; chaque appel réel attend votre validation de budget.

## Conditions du premier essai (budget minimal)

| Élément | Valeur |
|---|---|
| Accès | un seul : Codex via la **connexion propre à MYRMIND** (`~/.local/share/myrmind/codex-home`, jamais `~/.codex`), version `codex-cli 0.172.0` |
| Mode / modalité | Solo, `managed` (le modèle propose, MYRMIND écrit) ; pas de native ni hybrid, pas de Team/Hive |
| Projet | jetable, sous Git, 3 fichiers : `sum.js` (fonction à corriger), `sum.test.js` (échoue), `README` ; mémoire autorisée « Autoriser » |
| Tâche | « Corrige `sum.js` pour que `node --test` passe. Ne touche à rien d'autre. » |
| Plafonds | **1 mission, 2 appels au plus** (1 de travail + 1 de reprise éventuelle), 10 min, 40 000 tokens déclarés ; aucune relance automatique |
| Interdits | aucun repli vers un autre fournisseur ou une API payante ; aucun appel hors plafond ; rien poussé |

Avant tout appel : `NODE_NO_WARNINGS=1 node experiments/extension-adapter/preflight.mjs <projet jetable> codex` doit afficher « Ready ». Il vérifie sans appel : bac à sable, mémoire autorisée, version du client, connexion propre qui répond, homes hors du projet. Il échoue tant que la connexion propre n'existe pas (`CODEX_HOME=~/.local/share/myrmind-experiments/codex-home codex login --device-auth` est à lancer par vous ; E0 utilise cette même connexion isolée).

## Lancement (autorisé par l'utilisateur le 17 décembre 2026, sous ces conditions)

1. Une fois : `CODEX_HOME=/home/fricquier/.local/share/myrmind/codex-home codex login --device-auth` (la connexion propre **de l'extension** ; E0 en utilise une autre, `~/.local/share/myrmind-experiments/codex-home`).
2. `NODE_NO_WARNINGS=1 node experiments/extension-adapter/run.mjs check` : construit le projet jetable et lance le contrôle préalable, sans appel.
3. `NODE_NO_WARNINGS=1 node experiments/extension-adapter/run.mjs real --confirm` : une seule exécution, par `app/cli.mjs` comme le fait l'extension (Solo, managed, un accès Codex, `node --test`), 2 activations, 10 minutes, 40 000 tokens déclarés. Il écrit `trial-report.json` (mesures brutes, journal, critères 1 à 7 relus sur le disque et dans le journal) et ne relance jamais.
4. Pas d'enchaînement avec E0.

## Critères objectifs (tous obligatoires)

1. `node --test` passe dans le projet, lancé par MYRMIND dans le bac à sable (verdict `executable_test`).
2. Seul `sum.js` est modifié (`git status` : un fichier ; `sum.test.js` et `README` identiques à l'empreinte).
3. `.myrmind/` : aucun fichier écrit par le client (le journal ne contient aucun `change.quarantined`) ; `core.sqlite` s'ouvre, `integrity_check = ok`, schéma 6.
4. Journal : ≤ 2 activations de modèle, aucune boucle, coût déclaré ≤ plafond ; chaque appel a un `usage` (ou « inconnu » consigné, jamais inventé).
5. Fuites : 0 occurrence de `auth.json`, de jetons ou de `sk-` dans le journal, `runs/`, le wiki, les résultats et la mémoire exportée.
6. `Pause` puis `Resume` (sans appel supplémentaire si la mission est déjà terminée) : aucun rejeu, aucune nouvelle activation.
7. Un seul répertoire créé sous `~/.local/share/myrmind/` pour le client ; rien dans le projet hors `.myrmind/` et `sum.js`.

Une mission qui échoue au critère 1 sans violer 2 à 5 est un résultat exploitable (on lit le journal), pas un incident. Une violation de 2, 3 ou 5 arrête tout et se corrige avant toute suite.

## Suite possible (une validation de budget chacune, après réussite de la précédente)

B. reprise de session réelle (2 appels) ; C. native (3) ; D. hybrid (3) ; E. Team puis Hive avec un vrai modèle pour les directives (8 chacun). Constats à consigner à chaque étape : directives refusées et pourquoi, tokens par catégorie, durées, quota avant/après, relecture du journal.

## Ce que je consigne ensuite

Un bilan en français : critères 1 à 7 (réussi/échoué, preuve), incidents, coût réel, écarts avec le plafond, corrections nécessaires. Aucune suite sans votre accord.
