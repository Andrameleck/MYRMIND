# Vivacité de HIVE : la mission peut s'arrêter pendant que les agents « se reposent » (issue #37)

**Statut : caractérisation faite (23 décembre 2026) puis correction implémentée en 0.5.6 (PR dédiée, en attente de validation). La caractérisation ci-dessous est conservée telle quelle comme référence antérieure à la correction, avec une rectification de ses taux (voir l'encadré) ; la correction est décrite plus bas.** Sources : issue #37, `docs/tests-instables.md` (#35), `strategies/hive/`, `core/runtime.mjs`, outils `scripts/audit/hive-liveness.mjs`, `hive-liveness-report.mjs`, `hive-receptivity.mjs`.

> **Rectification (23 décembre 2026, en préparant la correction).** Les taux de la caractérisation (31 à 63 % d'arrêts prématurés) viennent d'une grille dont les instants de départ n'occupaient que 6 à 12 créneaux de 30 s distincts (40 à 48 départs espacés de 7,3 s). Les tirages dépendent du numéro de créneau : des missions voisines partagent les mêmes tirages et ne sont pas des échantillons indépendants, si bien que quelques fenêtres défavorables ont pesé sur beaucoup de missions. Avec des départs espacés de 37 créneaux et 7,3 s (48 créneaux distincts), le runtime d'avant la correction arrête prématurément **6 à 19 %** des missions à un seul agent (intervalles à 95 % de 2 à 32 %), **0 à 4 %** avec trois tâches, et **40 à 79 %** avec des seuils de réceptivité multipliés par 3. Le **mécanisme** (patience de 2 à 3 tirages contre une chance sur deux par époque) est inchangé ; l'**ampleur** de la caractérisation initiale était surestimée, et l'augmentation avec la durée des appels qu'elle rapportait n'est pas établie (voir plus bas).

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

## Correction (0.5.6) : une patience mesurée en occasions d'agir
Décision validée : option 1 (dimensionnement de la patience selon les époques et la réceptivité) et option 3 (distinguer inactivité et blocage structurel) ; l'option 2 est refusée (elle changerait la fréquence des tirages). **Inchangés** : seuils de réceptivité, formalisme des stimuli, dépôt, évaporation et diffusion, recrutement (homéostasie), règles de coordination, définition de l'époque (`finished.floor(now / 30 s)`).

**Contrat politique → runtime.** La politique HIVE ajoute à son plan un objet générique `patience` ; le runtime n'a aucune connaissance du formalisme stigmergique :
`{ id, until, cost, budget, maxMs, structural }` — `id` : l'occasion d'agir courante (l'époque) ; `until` : l'instant de la prochaine occasion ; `cost` : ce que consomme une occasion sans action ; `budget` : la patience totale ; `maxMs` : la borne de temps explicite ; `structural` : aucune action admissible et rien que le temps puisse déplacer. Une politique qui ne le fournit pas (SOLO, DELEGATION, TEAM) garde l'attente historique de 40 tours, inchangée.

**Probabilité d'agir.** Pour un agent libre, `activationProbability` (`strategies/hive/agent.mjs`) énumère les sous-ensembles de classes de besoin réceptives (un tirage indépendant par agent, époque et classe) et, pour chacun, la probabilité que le choix pondéré ne tombe pas sur le repos : ce n'est pas la réceptivité (le repos reste un candidat). Elle n'ajoute aucune règle et n'est calculée que sur ce que `choose` tire réellement. Pour la population : `q = 1 − Π(1 − q_agent)`. Chaque époque sans action consomme `−ln(1 − q)` d'un budget de `−ln(ε)`, avec ε = 1 % : pour q constant on retrouve `n = ⌈ln ε / ln(1 − q)⌉` époques ; q est recalculé à chaque époque (stimuli, profils, actions admissibles, population, ressources), donc la formulation est dynamique, sans hypothèse de constance. Aucun appel au modèle.

**Indépendance (hypothèses).** Les tirages sont des empreintes SHA-256 de (graine, 'receptive', agent, époque, classe) : indépendants entre agents, classes et époques ; le test compare la probabilité calculée à la fréquence tirée sur 20 000 époques pour trois profils. Non modélisé, dans le sens conservateur : les stimuli croissent avec l'âge d'un besoin (la réceptivité monte), l'homéostasie peut réveiller un agent entre deux époques. Non couvert : un refus au démarrage de l'appel (ressource, droit) : ce cas garde l'attente historique.

**Attente.** Le runtime attend la prochaine époque (au plus 1 s par tranche d'attente, comme avant), sans réévaluer entre deux frontières, et s'interrompt dès qu'un événement apparaît dans le journal (une demande de la personne, un arrêt) : la période d'inactivité recommence alors. Une horloge virtuelle (tests) est avancée sans attendre.

**Fins distinguées.** Inactivité temporaire : l'attente continue. Patience épuisée (risque résiduel ≤ 1 % ou 20 minutes) : le runtime rend `SUSPENDED` avec la cause `inactivity`, **la mission n'est pas close** et se reprend sans perte ni répétition (aucun événement n'est écrit par la suspension). Blocage structurel (aucune action admissible pendant 3 époques et aucun événement temporel en attente) : la mission se termine comme avant (`WAITING_USER` si une personne doit répondre, sinon `BLOCKED`/`FAILED`/`PARTIAL`) et `mission.closed` porte `cause: structural`. Un bail qui expire ou une demande sans réponse qui expire (10 min) vont à la personne : tant qu'un tel événement est en attente, l'attente est gratuite et bornée par lui (ce n'est pas une absence ; une première version sans cette règle fermait trop tôt la charge `never`, repérée par la grille et corrigée). Attente humaine, budget épuisé, plan à approuver : chemins inchangés. Aucun agent n'est recruté pour résoudre le défaut.

**Compatibilité.** Aucun schéma ni migration : `cause` est un champ optionnel de `mission.closed` (version 1). Les références expérimentales ont été enregistrées avec l'attente historique : `createRuntime({ patience: false })` (valeur du simulateur) les conserve, et `test-references` est inchangé et passe. `test-hive-slots` garde sa table historique (deux créneaux sur quatre fermaient la mission) et ajoute la table corrigée et un balayage de 30 créneaux consécutifs (tous `SUCCESS`).

## Validation expérimentale de la correction (sans appel réel)
Même banc que la caractérisation (vrai moteur et bac à sable, modèle de substitution, temps ×50, durées 0,5 s, 10 s, 60 s et tirées des 81 appels réels) ; trois moteurs : **A** d'avant la correction, **B** patience très large (40 → 4 000 tours : contrefactuel), **C** corrigé (risque 1 %), et **C001** (risque 0,1 %). 48 départs par condition, **un créneau distinct chacun**. Arrêt prématuré = pas `SUCCESS` alors que B réussit au même instant de départ. Intervalles à 95 % de Wilson.

| Scénario | Succès A | Succès B | Succès C | Prématurés A | Prématurés C |
|---|---|---|---|---|---|
| une tâche, un agent (`sum`, `plain`), quatre durées | 81–94 % | 100 % | 96–98 % | 6–19 % | 2–4 % (1 à 2 missions sur 48) |
| trois tâches indépendantes | 96–100 % | 100 % | 100 % | 0–4 % | 0 % |
| une tâche, **réceptivité très faible** (seuils ×3, copie jetable) | 21–23 % | 100 % | 98 % | 77–79 % | 2 % |
| trois tâches, réceptivité très faible | 52–60 % | 100 % | 98 % | 40–48 % | 2 % |
| `never` : le modèle ne livre jamais le bon résultat (et `chain` : une tâche dépend d'elle) | 0 % (`WAITING_USER` 74/96, `BLOCKED` 8, `FAILED` 14 ; `chain` : 41/48 et `BLOCKED` 7) | `WAITING_USER` | 0 % (`WAITING_USER` 96/96 ; `chain` : 47/48) | – | 0 |
| budget trop petit / plan à approuver | `BUDGET_EXHAUSTED` / `HALTED` | idem | idem | – | 0 |

C001 : mêmes résultats (98 % de succès à une tâche, 100 % en réceptivité très faible). Le résidu à 2 % (une mission) est la même fenêtre de créneaux défavorable à C et à C001 (cinq tirages de suite sans action à q ≈ 0,77) : un événement rare, pas une borne mal dimensionnée.

Coûts et population : **aucune différence** d'appels (4 par mission à une tâche, 13 à trois), d'agents (1 ou 3), d'époques évaluées ni de temps cumulé d'inactivité entre A, B et C en réceptivité normale ; le temps total des missions de C est celui de B (médianes à quelques secondes près) ; en réceptivité très faible, C attend comme B (≈ 125 s d'inactivité contre 49 s pour A, qui s'arrête avant d'avoir agi). Itérations du runtime : mesurées par le nombre de minuteries armées (proxy), égales entre A, B et C en réceptivité normale. Coûts simulés : proportionnels aux appels, donc égaux. Robustesse au facteur de temps : à K = 20 et K = 100 (32 départs), C ne compte aucun arrêt prématuré (A : 3 à 9 %).

Cas réellement bloqués : un but jamais atteint (`never`, `cycle`) finit en `WAITING_USER` pour C comme pour B (les 22 « FAILED/BLOCKED » de A étaient des arrêts avant d'arriver à la personne). Le scénario `cycle` (dépendances circulaires) n'est **pas** une dépendance impossible : le moteur écarte le plan cyclique et garde le but en une seule tâche. La dépendance impossible atteinte par un échec est le scénario `chain` (une tâche dépend d'une autre que le modèle ne livre jamais juste ; 48 départs) : A rend la main à la personne (`WAITING_USER`) 41 fois et ferme `BLOCKED` 7 fois ; C rend la main 47 fois (médiane 163 s, A : 150 s) et suspend une fois pour inactivité ; B, qui ne s'arrête pas, rend la main après ≈ 4 800 s (2 missions mesurées sur les 48 prévues, le contrefactuel étant trop long à rejouer). Le blocage structurel pur (aucune action admissible, aucun événement en attente) est couvert par un test unitaire, la grille n'ayant produit aucun cas de ce genre.

**Pourquoi les arrêts prématurés augmentaient avec la durée des appels.** Avec des départs indépendants le taux de A est de 10, 8, 17 et 6 % pour 0,5 s, 10 s, 60 s et la durée empirique (`sum`) ; 60 s contre les trois autres : 8/48 contre 12/144, Fisher exact p = 0,11 : **non établi**. Le mécanisme explique un taux par période d'inactivité indépendant de la durée de l'appel (2 ou 3 tirages par attente) ; la hausse de 31 % à 63 % de la caractérisation venait de la grille (créneaux partagés), pas d'un effet de la durée.

## Limites de cette validation
Modèle de substitution ; trois à quatre familles de scénarios ; une seule graine de mission en production (0) ; temps accéléré (les entrées-sorties réelles, comme un contrôle par un shell, durent K fois plus longtemps en temps virtuel) ; 2 % de missions suspendues en réceptivité normale à risque 1 % (une période d'inactivité sur cent finit en suspension reprenable : c'est l'objectif théorique, pas une garantie de réussite d'une mission) ; la fréquence avec de vrais modèles et de vraies missions n'est pas mesurée. Les missions voisines d'une même grille partageaient leurs tirages : c'est ce qui a été corrigé ici, et ce qu'une future grille doit éviter (`--step`).

## Reproduction
`node scripts/audit/hive-liveness.mjs --engine <copie> --scenarios sum,plain,three,never,chain --durations 0.5,10,60,emp --starts 48 --step 1117300 --out f.jsonl` pour chaque moteur (A : le moteur d'avant, commit `e96406c` ; B : A avec `MAX_IDLE = 4000` ; C : le moteur corrigé), puis `node scripts/audit/hive-patience-report.mjs <dossier>`. Les données brutes (non versionnées) sont dans le dépôt du banc (`results/hive-liveness-37/patience`, `patience2`, `patience3`) et sauvegardées dans `~/.local/share/myrmind-bench-backups/hive-patience-37-20261223.tar.gz` (SHA-256 `3d680ed0dcd3307684d289eeec09ac69d9984fbabf2b35b1d04914689d35b2f0`) ; `patience` et `patience2` sont les grilles intermédiaires (créneaux partagés, première version de C) : conservées, non utilisées pour les conclusions.
