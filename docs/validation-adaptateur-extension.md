# Validation réelle de l'adaptateur de l'extension (distincte de E0)

E0 valide l'adaptateur de l'expérience (`experiments/codex-solo/`). Son succès **ne valide pas** l'adaptateur de l'extension (`adapters/agent.mjs` + `backends/*`), qui est un autre code. Rien ici n'est lancé : chaque étape réelle exige votre validation de budget.

## Avant tout (sans appel)

`NODE_NO_WARNINGS=1 node experiments/extension-adapter/preflight.mjs <projet jetable> codex` : bac à sable, mémoire autorisée, version du client, connexion propre, homes hors projet. Aucun appel.

## Étapes (une validation de budget chacune)

| Étape | Ce qu'on vérifie | Plafond proposé |
|---|---|---|
| A. Managed, Solo | une tâche d'un projet jetable (Git, test qui échoue) ; le test passe ; aucun fichier hors périmètre ; `.myrmind/` intact | 3 appels, 10 min, 60 000 tokens déclarés |
| B. Reprise | arrêter (Pause) puis Resume ; la session du client est reprise (identifiant conservé) ; pas de rejeu | 2 appels de plus |
| C. Native | le client agit dans sa copie ; un changement hors périmètre met la tâche en quarantaine ; rien n'est écrit dans `.myrmind/` | 3 appels |
| D. Hybrid | explore avec ses outils, modifie par MYRMIND | 3 appels |
| E. Organisation | Team puis Hive : les directives d'un vrai modèle (ordres refusés journalisés, aucune boucle) | 8 appels chacun |

Constats à consigner : directives refusées et pourquoi ; tokens par catégorie ; durées ; quota avant/après ; relecture du journal ; fuites (`auth.json`, jetons) dans journaux, wiki, résultats = 0.

## Conditions communes

Connexion propre à MYRMIND (pas la connexion habituelle) ; aucune dépense supplémentaire, aucun repli automatique vers un autre fournisseur ni une API payante ; projet jetable sous Git ; rien poussé.
