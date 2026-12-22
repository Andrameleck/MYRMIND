# Vivacité de HIVE : la mission peut s'arrêter pendant que les agents « se reposent » (issue #37)

**Statut : caractérisation faite (23 décembre 2026), sans appel réel et sans modification du moteur ; décision de correction non prise.** Sources : issue #37, `docs/tests-instables.md` (#35), `strategies/hive/`, `core/runtime.mjs`, outils `scripts/audit/hive-liveness.mjs`, `hive-liveness-report.mjs`, `hive-receptivity.mjs`.

## Question
Une mission HIVE avec un seul agent finit `BLOCKED` pour une part des essais, alors que les mêmes missions aboutissent si on les laisse continuer. Est-ce un défaut de vivacité, ou un comportement voulu ?

## Mécanisme (code)
1. Un agent n'agit sur une classe de besoin que s'il est « réceptif » : un tirage `draw(graine, 'receptive', agent, époque, classe) < r`, avec `r = s² / (s² + θ²)` (s : signal le plus fort, θ : seuil de son profil). **Le tirage est fait une fois par époque.** L'époque vaut `finis.créneau`, `finis` étant le nombre d'activations terminées et `créneau = ⌊horloge / 30 s⌋`.
2. Quand rien n'est en cours et que des tâches restent ouvertes, le runtime attend **au plus `MAX_IDLE = 40` fois ≈ 1 s** (`core/runtime.mjs`, `adapter.next`), puis ferme la mission avec le statut calculé (`BLOCKED` si une tâche attend ou est en revue).
3. **Une fenêtre d'attente de ≈ 40 s ne traverse donc que 1 ou 2 frontières de créneau : 2 ou 3 époques, 2 ou 3 tirages par agent.** Si l'agent ne tire « réceptif » dans aucune, la mission se ferme alors que le tirage de l'époque suivante l'aurait fait agir.

## Ce que dit la règle toute seule (`hive-receptivity.mjs`, fonctions réelles du moteur)
Pour un agent généraliste (seuil 0,5) : tâche jamais travaillée, plancher 1,0 : r = 0,80 ; tâche prête juste après une activité (0,5) : r = 0,50 ; livraison en revue (0,7) : r = 0,66 ; réparation après refus (0,6) : r = 0,59. Probabilité de ne jamais agir en 2 ou 3 époques : 4 % ou 1 % (tâche neuve) ; **25 % ou 12 % (prête, 0,5)** ; 11 % ou 4 % (revue). Pour être à 99 % d'avoir agi, il faut **4 à 7 époques (2 à 3,5 minutes) pour la plupart des cas, 15 pour une tâche juste prête avec un profil non spécialisé**, soit 3 à 12 fois les 40 s accordées. Les profils spécialisés (constructeur : seuil 0,2) en demandent moins.

## Simulation (vrai moteur, vrai bac à sable, modèle de substitution, **temps accéléré 50 fois, sans appel réel**)
Le temps est mis à l'échelle (`Date.now` et `setTimeout`), pas le moteur : les créneaux de 30 s, les attentes d'une seconde et les baux se comportent comme en production. Chaque mission est jouée **deux fois** : avec la borne de production (40 attentes) et avec **la même borne portée à 4 000** dans une copie jetable du moteur (le moteur du dépôt n'est pas modifié). Une mission qui n'aboutit pas avec 40 et aboutit avec 4 000 est un **arrêt prématuré** : elle n'a pas besoin d'une autre règle, seulement de temps.

Facteurs : instant de départ (40 à 80 phases dans le créneau de 30 s), durée d'un appel au modèle (0,5 s, 10 s, 60 s, et **tirée des 81 appels réels du banc** : médiane 15 s, p90 85 s, maximum 273 s), scénario : une tâche avec un refus puis une réparation (`sum`), une tâche livrée juste du premier coup (`plain`), trois tâches indépendantes (`three`, jusqu'à 3 agents). 600 missions de ce type, chacune jouée deux fois (1 200 exécutions), plus 44 missions de classes de contrôle, elles aussi jouées deux fois ; la graine de mission est toujours 0 en production (`runMission` n'en passe pas), elle ne varie donc pas : le hasard varie par l'époque, c'est-à-dire par l'instant de départ.

| Scénario (agents) | Durée d'un appel | Missions | Terminées | **Arrêts prématurés** |
|---|---|---|---|---|
| une tâche, un agent (`sum`, `plain`) | 0,5 s | 80 | 55 | **25 (31 %)** |
| | 10 s | 80 | 48 | **32 (40 %)** |
| | 60 s | 80 | 30 | **50 (63 %)** |
| | tirée des appels réels | 160 | 82 | **78 (49 %)** |
| trois tâches indépendantes (1 à 3 agents) | 0,5 s, 10 s, 60 s, réelle | 200 | 198 | 2 (1 %) |

- **Tous** les arrêts prématurés aboutissent avec la patience portée à 4 000 ; il y faut le plus souvent **200 à 400 s** (médiane 267 s, 90 % à 391 s, maximum 599 s), soit 5 à 15 fois la fenêtre de 40 s.
- Classes de contrôle (12 à 16 missions, mêmes résultats avec et sans patience, donc **non prématurées**) : budget épuisé → `BUDGET_EXHAUSTED` ; plan à approuver par la personne → `HALTED` ; modèle qui ne livre jamais le bon résultat → l'escalade passe à la personne (`WAITING_USER`).
- Aucune mission n'est restée sans solution malgré la patience : **aucun cas d'absence structurelle** n'est apparu dans ces scénarios.
- La phase de départ dans le créneau change la fréquence (16 % à 36 % des missions selon la tranche de 5 s dans la grille à durées fixes), sans région sûre.

## Lecture
Distinctions demandées :
| Cas | Observé | Comportement |
|---|---|---|
| Absence temporaire d'activité | oui : l'agent unique ne tire pas « réceptif » pendant 2 ou 3 époques, puis agirait | **normal pour la règle** (l'agent se repose parfois) |
| Absence structurelle de solution | non dans ces scénarios ; la règle ne l'engendre pas (plancher de signal ≥ 0,5 pour une tâche prête, donc r > 0) | n'existe pas ici |
| Blocage par dépendance ou permission | oui, correct : approbation de plan, escalade à la personne | **voulu**, identique avec ou sans patience |
| Épuisement du budget | oui, correct : `BUDGET_EXHAUSTED` | **voulu** |
| **Arrêt prématuré du runtime** | **oui : 31 à 63 % des missions à un seul agent** | **défaut de vivacité, au sens où la borne de patience n'est pas dimensionnée sur la cadence des tirages** |

**Conclusion** : l'arrêt n'est pas le résultat d'une règle de coordination défaillante : c'est une **incommensurabilité entre la patience du runtime (≈ 40 s, 2 à 3 tirages) et la cadence et les probabilités des tirages (une chance sur deux par époque de 30 s)**. Le texte du runtime dit que les agents peuvent se reposer « un nombre borné de fois » : la borne est voulue ; sa valeur ne l'est vraisemblablement pas, puisqu'elle fait échouer une mission sur deux avec un seul agent. Le statut `BLOCKED` ne dit d'ailleurs pas qu'il s'agit d'un délai d'inactivité.

**Ce qui n'est pas établi.**
- Pourquoi le taux monte avec la durée d'un appel (31 % à 63 %) : non expliqué (hypothèse non testée : davantage de points de décision entre lesquels un agent peut se reposer).
- La fréquence avec un vrai modèle et de vraies missions : les 4 missions HIVE réelles du banc (un seul agent) ont fini 2 `SUCCESS` et 2 `FAILED`, aucune `BLOCKED` : trop peu, sans lien établi.
- L'effet de plusieurs agents est observé (1 % d'arrêts avec 3 tâches) mais non analysé en fonction du nombre d'agents éveillés.

## Limites de la simulation
Modèle de substitution (réponses justes, durées tirées) ; temps accéléré (les entrées-sorties réelles, comme un contrôle par un shell, durent 50 fois plus longtemps en temps virtuel) ; trois familles de scénarios ; une seule graine de mission ; aucun appel réel ; la copie à patience large sert de contrefactuel, non de correction proposée.

## Options, **non appliquées** (aucune règle stigmergique ni aucun seuil modifiés)
1. Exprimer la patience en **époques** (ou en temps) dimensionnées sur la probabilité d'agir (par exemple, assez d'époques pour 99 % d'une action pour le profil le moins réceptif présent), au lieu d'un nombre fixe d'attentes.
2. Faire intervenir le compteur d'attentes dans l'époque, de sorte que chaque attente soit un tirage : change le modèle de hasard, à discuter avec les références expérimentales.
3. Fermer sur un statut qui dit « inactivité » plutôt que `BLOCKED`, pour que la personne sache qu'une reprise suffirait.
4. Ne rien changer et le documenter comme comportement voulu : incompatible avec le constat d'une mission sur deux perdue pour un agent unique.
Toute option change des missions HIVE et demande de conserver les références expérimentales et de mettre à jour `test-hive-slots` (caractérisation).

## Reproduction
`node scripts/audit/hive-receptivity.mjs` ; `node scripts/audit/hive-liveness.mjs --out f.jsonl --scenarios sum,plain,three --durations 0.5,10,60,emp --starts 40` pour la borne de production, la même commande avec `--engine <copie du moteur dont MAX_IDLE vaut 4000>` pour la patience large ; `node scripts/audit/hive-liveness-report.mjs <dossier>`. Données brutes (environ 1 300 exécutions, non versionnées) : dossier `results/hive-liveness-37/` du banc, sauvegarde `hive-liveness-37-20261223.tar.gz` (sha256 `775c48284da9c5c792c2f4bc300ce55a5b34ca37954e570084ad1ad300ca63b3`). Durées d'appels : `scripts/audit/call-durations.json`.
