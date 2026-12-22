# Sonde du cache fournisseur, étape 1A (issue #31)

**Statut : à jour** · 22 décembre 2026 · sources : issue #31, [protocole de validation comparative](../idees/protocole-validation-comparative.md), dépôt du banc MYRMIND-BENCH (`docs/sonde-cache.md`, `docs/sonde-1A-resultats.md`, `probe/`).

## Résultat en une phrase

**Résultat négatif dans les conditions testées** : sur le chemin d'accès essayé, le fournisseur n'a déclaré **aucun cache attribuable au contenu des prompts**, même pour un prompt identique rejoué une seconde plus tard, et l'ordre stable des blocs (#28) n'a produit **aucune différence mesurable**. Aucune économie n'est déclarée. Le résultat ne dit rien des autres fournisseurs, d'autres modèles, d'autres tailles de prompt ni des sessions persistantes.

## Ce qui a été exécuté

| Élément | Valeur |
|---|---|
| Date et durée | 22 décembre 2026, 12 h 27 à 13 h 28 UTC (≈ 1 h 01) |
| Moteur | MYRMIND 0.5.5, commit `9f3adbaf8c6f5efc3276ee0b0443b841df6ff2ae`, arbre propre |
| Banc | MYRMIND-BENCH, branche `adaptive-par-execution`, commit de la sonde `a4ad673` (analyse ajoutée ensuite : `6a68964`) |
| Chemin d'accès | client Codex (0.172.0) dans le bac à sable du moteur, connexion par abonnement propre à MYRMIND ; modèle `gpt-6.1-sol`, effort bas ; aucun paiement à l'usage, aucun repli |
| Autorisation | écrite, limitée à 1A : 15 appels, 400 000 jetons pondérés, aucune relance ; terminée avec l'étape |
| Plan | 15 appels, empreinte `f53245e137f13eaafc3307155c61404b13fcde1e78f8e01f836ef6748bfaabea`, prompts construits par l'adaptateur de MYRMIND sur un projet synthétique de 14 fichiers (≈ 46 000 caractères) |
| Quota avant / après | fenêtre de 5 h 12 % → 35 %, hebdomadaire 33 % → 37 % (toute l'activité du compte, pas seulement la sonde) ; aucun crédit payant |
| Arrêt | « completed » : 15 appels réussis, 0 échec, 0 relance, 0 appel sans données d'usage ; aucune condition d'arrêt de sécurité déclenchée |

## Les 15 appels (valeurs déclarées par le client)

Chaque appel : ≈ 27 200 jetons d'entrée totale, 15 de sortie, 0 de raisonnement, 0 cache écrit, 4,1 à 5,6 s. `préfixe` = caractères communs avec l'appel précédent du même groupe ; `délai` = temps réellement écoulé depuis la fin de l'appel froid.

| # | Appel | Groupe, ordre | Préfixe | Délai (s) | Entrée fraîche | Entrée totale | Cache lu | Pondérés | Cumul |
|---|---|---|---|---|---|---|---|---|---|
| 1 | pair-0-cold | paire 0, historique | — | — | 27 197 | 27 197 | 0 | 27 272 | 27 272 |
| 2 | pair-0-warm | paire 0, historique | 49 214 | 1 | 27 197 | 27 197 | 0 | 27 272 | 54 544 |
| 3 | isolation | isolation, historique | — | 0,8 | 27 197 | 27 197 | 0 | 27 272 | 81 816 |
| 4 | pair-600-cold | paire 600, historique | — | — | 27 199 | 27 199 | 0 | 27 274 | 109 090 |
| 5 | pair-1800-cold | paire 1 800, historique | — | — | 27 200 | 27 200 | 0 | 27 275 | 136 365 |
| 6 | pair-3600-cold | paire 3 600, historique | — | — | 27 200 | 27 200 | 0 | 27 275 | 163 640 |
| 7 | arm-historical-1 | bras historique | — | — | 22 847 | 27 199 | **4 352** | 23 357 | 186 997 |
| 8 | arm-historical-2 | bras historique | 113 | 0,6 | 27 215 | 27 215 | 0 | 27 290 | 214 287 |
| 9 | arm-historical-3 | bras historique | 113 | 1 | 27 219 | 27 219 | 0 | 27 294 | 241 581 |
| 10 | arm-stable-1 | bras stable | — | — | 27 197 | 27 197 | 0 | 27 272 | 268 853 |
| 11 | arm-stable-2 | bras stable | 7 137 | 1,1 | 22 861 | 27 213 | **4 352** | 23 371 | 292 224 |
| 12 | arm-stable-3 | bras stable | 10 538 | 0,8 | 27 217 | 27 217 | 0 | 27 292 | 319 516 |
| 13 | pair-600-warm | paire 600, historique | 49 216 | 600,6 | 27 199 | 27 199 | 0 | 27 274 | 346 790 |
| 14 | pair-1800-warm | paire 1 800, historique | 49 217 | 1 800,9 | 27 200 | 27 200 | 0 | 27 275 | 374 065 |
| 15 | pair-3600-warm | paire 3 600, historique | 49 217 | 3 601 | 22 848 | 27 200 | **4 352** | 23 358 | 397 424 |

Durées d'appel, valeurs exactes et analyse automatique : `analysis.md` et `analysis.json` dans le banc.

## Lecture

1. **Existence du cache de contenu : non observée.** Les paires à 1 s, 600 s, 1 800 s n'ont rien lu ; la paire à 3 601 s a lu 4 352 jetons, exactement la valeur des deux autres cas.
2. **Persistance : non mesurable**, faute de cache de contenu à faire durer.
3. **Isolation par première ligne : non démontrée, non réfutée par un effet de contenu.** Les appels froids et l'appel d'isolation n'ont aucun cache de contenu. Mais le bloc de 4 352 jetons est apparu une fois sur un appel froid : une première ligne propre à MYRMIND ne peut pas isoler ce que le client ajoute en amont.
4. **Ordre stable des blocs : aucun effet mesuré.** Bras historique et bras stable : même cache lu (4 352 jetons sur un appel de chaque bras), pondérés 77 941,2 contre 77 935,2, malgré des préfixes communs de 113 contre 7 137 et 10 538 caractères.
5. **Économie réellement observée attribuable à MYRMIND : aucune.** L'écart de 14,4 % entre les deux appels de la paire à 3 601 s vient du seul bloc de 4 352 jetons.

### Le bloc de 4 352 jetons : une hypothèse, pas une démonstration

Il apparaît sur 3 appels sur 15, sans lien avec le délai, le contenu ni l'ordre, y compris sur un appel froid ; on le retrouve à l'identique dans des journaux antérieurs. **L'hypothèse fortement suggérée** est qu'il correspond à un préfixe fixe interne du client ou du service, indépendant de MYRMIND. Elle n'est **pas démontrée** : le texte envoyé en amont par le client n'est pas observable, et une explication par un autre mécanisme du fournisseur n'est pas exclue.

### Journaux antérieurs

Sur les 81 appels des journaux du banc, 35 n'ont aucun cache lu et 46 en ont ; les valeurs non nulles sont presque toutes des multiples du même ordre de grandeur (4 352, 4 480, 8 704, 8 960), quelle que soit la taille du prompt ; 2 seulement dépassent deux blocs (6 784 et 19 712), **non expliquées**. Les « 19 % de cache sur les appels suivants » de l'étape 0 sont donc, pour l'essentiel, une somme de blocs de cette sorte, non un cache de contenu démontré. Cette lecture est une analyse de valeurs déclarées, sans appel.

## Consommation et écarts entre estimation et mesure

| Grandeur | Estimé (plan) | Déclaré | Écart |
|---|---|---|---|
| Entrée par appel | ≈ 22 900 jetons | ≈ 27 200 jetons | **+ 18,8 %** par rapport à l'estimation |
| Pondérés, 15 appels | 366 166 (pire cas sans cache) | 397 423,6 | **+ 8,5 %** par rapport à l'estimation |
| Plafond de l'autorisation | 400 000 | 397 423,6 (99,4 %) | marge de 2 576 jetons |

Causes de l'écart : le code se découpe en plus de jetons que ne le suppose la règle « 4 caractères par jeton » ; les instructions ajoutées par le client ont été déduites d'un palier antérieur. Le plafond n'est vérifié **qu'entre les appels** : il n'est pas une garantie absolue, et il aurait été dépassé avec un seul appel de plus. Provenance des chiffres : l'estimation est calculée ; tout le reste est **déclaré** par le client (aucune valeur simulée dans ce tableau).

## Limites de l'expérience

- Un fournisseur, un client, un modèle, un effort, une seule exécution : pas de dispersion estimable, pas d'intervalle.
- Appels **indépendants** (une invocation du client par appel, home vierge), c'est-à-dire la politique `stateless`. **Le défaut du produit est `hybrid`** (reprise de la session du client tant que le contexte reste sous 60 % de la fenêtre et sous 8 tours) : la sonde ne dit rien d'une session persistante ni d'une conversation reprise, donc rien du fonctionnement par défaut sur ce point. Les campagnes antérieures du banc étaient aussi `stateless`.
- Prompts de ≈ 47 000 caractères sur un projet synthétique ; les missions réelles de développement en envoient ≈ 14 000.
- Les requêtes internes du client sont invisibles ; le comptage est celui du client.
- Un résultat négatif **ne réfute pas** H28 en général : il l'écarte pour ce chemin d'accès, à cette date.
- La sonde ne mesure pas la qualité des réponses (sortie de 15 jetons à dessein).

## Données conservées

Dans MYRMIND-BENCH (dépôt local sans dépôt distant ; données brutes hors du contrôle de version, sauvegardées hors du dépôt avec droits 0600) :

| Fichier | sha256 |
|---|---|
| `results/sonde-1A/plan.json` | `f53245e137f13eaafc3307155c61404b13fcde1e78f8e01f836ef6748bfaabea` |
| `results/sonde-1A/run/calls.jsonl` | `310da2f14e9f4a48e64584841acc98b6c4dddf0d597572ba8f43031ed3756124` |
| `results/sonde-1A/run/manifest.json` | `ae36d73d53ee9239ff9f6e628e999d32ee90a4283913b7fccffa9245f469f0db` |
| `results/sonde-1A/run/summary.json` | `2346fe02ec5b575ca92832ef501e49e32b8c6e4a6519733cfffe0a01321d48b1` |
| `results/sonde-1A/run/analysis.json` | `2d937ebf48a9986123778e241fdda98c7806c5fb559d17f9a3020e51526ce7b0` |
| `results/sonde-1A/run/analysis.md` | `c17845ee5ac95ff6fda4b3f6602fad15edc2fea9389cc8672097ddb32f88b154` |
| `protocols/authorisation.sonde-1A.json` (versionné) | `78ef17dfbc4cec5c13ea15f93a3d9ac74a033d4347fa38bd519ec69bde1dbe3a` |

Rejeu de l'analyse : `node probe/analyse.mjs results/sonde-1A/run results/sonde-1A/plan.json` depuis le banc (commit `6a68964` ou postérieur).

## Décision

Le mécanisme `context` (#28) est conservé, avec ses tests, **désactivé par défaut**. Aucune économie n'est déclarée. Les investigations supplémentaires sur l'ordre stable (étape 1B, sondes de session persistante, autre fournisseur) sont **suspendues** ; elles pourront être rouvertes si une autre modalité d'accès ou une autre gestion des sessions le justifie.
