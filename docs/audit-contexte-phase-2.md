# Audit du contexte transmis aux modèles (préalable à la phase 2)

> **Document daté (20 décembre 2026).** Les chiffres et la cartographie décrivent le moteur de cette date ; ils ne valent pas pour 0.6.x sans nouvelle mesure. Conservé tel quel.

20 décembre 2026. **Audit seulement** : aucun code du moteur modifié, aucune issue créée, aucun appel réel. Il s'appuie sur les 19 journaux du banc, les mesures de la phase 1 (#5, #6, #7, #8), le code de construction des prompts (`adapters/agent.mjs`, `core/context.mjs`, `core/runtime.mjs`, `strategies/`) et les documents fondateurs CORE et ADAPTIVE (`docs/models/`). HydroSim n'est utilisé que comme **scénario** de mesure, jamais comme cible fonctionnelle. Scripts reproductibles : `scripts/audit/journals-input.py` (journaux, lecture seule) et `scripts/audit/prompt-by-action.mjs` (composition exacte par action, faux client).

## 1. Sources, et ce qu'elles permettent

| Source | Donne | Ne donne pas |
|---|---|---|
| 19 journaux du banc (moteur 0.3.71 ou 0.4.0), dont 14 avec appels : volume **déclaré** par appel (`input`, `cacheRead`, `output`), `promptChars`, action, tâche, révision, `context.built` | volumes réels par action et par organisation ; part de cache déjà obtenue ; écart déclaré/estimé | la **composition** du prompt (ils précèdent #6) ; le texte des prompts ; le moteur courant (les prompts ont pu changer depuis 0.3.71) |
| Composition mesurée par le code courant (faux client, espace de travail réel : les 14 fichiers livrés par HIVE sur HydroSim, 46 234 octets) | **exact** : caractères par classe, par action | les volumes réels ; le contexte ajouté par le client |
| Mission témoin des quatre organisations (`prompt-corpus`) | structure des prompts par organisation | échelle réaliste (fichier de 30 octets) |

Un seul modèle et un seul client (`gpt-6.1-sol`, Codex) : les chiffres ne se transposent pas à un autre tokenizer. 14 journaux, un essai par cellule : des **ordres de grandeur**, pas des statistiques.

## 2. Constats chiffrés

**Où vont les jetons d'entrée** (déclarés, palier 1, une exécution par organisation) :

| Organisation | Entrée déclarée | Part par action | Cache déjà obtenu | Sortie ×5 / total pondéré |
|---|---:|---|---:|---:|
| SOLO | 7 649 | produire 100 % | 37 % | 86 % |
| DELEGATION | 552 536 | vérifier 45 %, produire 23 %, réparer 16 %, découper (`split`) 13 % | 22 % | 26 % |
| TEAM | 415 222 | vérifier 38 %, **répondre (`reply`) 30 %**, réparer 21 % | 16 % | 24 % |
| HIVE | 230 273 | **décider 41 %**, vérifier 36 %, réparer 16 % | 13 % | 31 % |

1. **Le code livré domine le prompt géré par MYRMIND.** Mesure exacte (code courant, espace de travail de 46 234 octets) : pour `produce`, `repair`, `reply` et `verify`, la classe `code` fait **46 548 caractères sur 46 861 à 47 819**, soit 97 à 99 % ; les instructions du moteur font 293 à 1 247 caractères (< 3 %), l'objectif et la tâche quelques dizaines à quelques milliers. Les actions sans tâche (`organize`, `decide`, `steer`) font 750 à 1 428 caractères. **Ce n'est donc pas la verbosité des instructions qui coûte, c'est le nombre de fois où l'on renvoie les fichiers.**
2. **Les fichiers sont renvoyés en entier à chaque appel qui touche la tâche, quelle que soit l'action** (`show(writeSet)` dans `adapters/agent.mjs`), y compris pour *répondre à un message* (`reply`, 47 019 caractères : 46 548 de code pour 449 d'instructions). Exact pour le code courant ; dans les journaux, `reply` pèse 30 % de l'entrée de TEAM.
3. **La retransmission est massive entre révisions.** Dans le palier 1, 28 des 38 appels `verify`/`repair`/`reply` sont à la révision ≥ 2 et portent **74 %** de l'entrée de ces trois actions (617 760 sur 831 051). D'une révision à la suivante, **70 à 90 % des fichiers sont identiques à l'octet près** (empreintes des livraisons : 10 sur 12, 11 sur 15 puis 14 sur 15, 9 sur 10 ; en nombre de fichiers, pas en octets). La session est `stateless` par défaut, et, **repris, un prompt n'est pas plus court** (les mêmes blocs sont reconstruits).
4. **Le client ajoute à chaque appel un contexte que MYRMIND ne contrôle pas.** Sur 81 appels avec entrée déclarée : écart déclaré − estimé (caractères / 4) **médian 10 348 jetons**, p10 4 426, p90 17 688, minimum 650 (quand une part est lue en cache) ; l'écart total est 53 % de l'entrée déclarée (palier 1 et 0 bis : 1 374 512 déclarés pour 644 149 estimés). Un appel d'un prompt de 3 500 jetons déclare 14 100 : **environ 10 000 jetons par appel sont un coût fixe du client** (instructions de base, schéma de sortie, outils). L'adaptateur désactive déjà ce qu'il peut (`--ignore-user-config`, `--ignore-rules`, `skills.include_instructions=false`, `include_permissions_instructions=false`, `include_environment_context=false`).
5. **Le wiki et la mémoire coûtent peu et sont déjà bornés.** Le paquet de contexte plafonne à ~7 000 jetons estimés (`BUDGET`) ; mesuré dans `context.built` : 2 923 jetons au total pour HIVE (3 % de son entrée estimée), 14 841 pour TEAM (6 %), 31 954 pour DELEGATION (12 %). Aucune assertion dupliquée (33 sur 33 distinctes pour DELEGATION, 14/14 TEAM, 9/9 HIVE) ; messages TEAM : 11 dont 9 distincts, 2 838 caractères en tout (~700 jetons) : **la déduplication exacte n'a rien à gagner ici.**
6. **Le cache du fournisseur joue déjà** (276 736 jetons lus en cache sur 1,65 M de volume, 17 %, poids 0,1) mais de façon irrégulière (0 à 37 % selon l'appel), parce que les blocs stables et volatils sont mélangés : le prompt est assemblé « paquet de contexte (objectif, tâche, wiki, messages) → instructions du moteur → refus et historique → catalogue de compétences → liste des fichiers → code ». **Le préfixe commun entre deux appels successifs sur la même tâche s'arrête donc au premier bloc volatil, avant le code, qui est le plus gros bloc.**
7. **Un appel inutile coûte ≈ 10 000 jetons avant d'avoir envoyé un seul caractère.** Toute optimisation qui ajoute un appel (synthèse, résumé, deuxième tour de lecture) doit économiser plus que cela pour être rentable. C'est la contrainte qui élimine la « synthèse cognitive » de la liste.
8. **Un écart à élucider** *(résolu le 20 décembre : voir la mise à jour en fin de document)*. Dans les journaux 0.3.71, les 3 appels `decide` de HIVE font 43 000 à 50 000 caractères (41 % de son entrée) ; le code courant produit 750 caractères pour la même action (sans tâche : aucun code). Soit le comportement a changé depuis, soit la mesure synthétique ne reproduit pas la brief réelle. **Non tranché** : une exécution HIVE du code courant avec composition lèvera le doute.

## 3. Cartographie des informations

| Classe (#6) | Nature | Retransmise ? | Propre à une organisation ? | Contrôle | Suppression sans risque ? |
|---|---|---|---|---|---|
| `engine` (consigne d'action, règles, format, vocabulaire d'opérations) | **statique** par action | à chaque appel ; ~0,3 à 1,2 k caractères | non | MYRMIND | non supprimable ; **déplaçable** (préfixe) |
| `objective` | statique par mission | à chaque appel (borné à 1 400 jetons par `BUDGET.goal`) ; ≈ 1,5 k jetons pour HydroSim | non | MYRMIND | **noyau invariant** (ADAPTIVE §Context Engine : jamais supprimé) ; déplaçable |
| `task` | dynamique (par tâche, révision) | quelques lignes | non | MYRMIND | non |
| `organisation` | statique par rôle | `organize`/`steer` : 1,7 k (DELEGATION, HIVE), 2,6 k caractères (TEAM) ; profils | **oui** (brief d'orchestrateur, vocabulaire d'ordres, pair HIVE) | MYRMIND | non (droits, canaux autorisés) |
| `wiki` | dynamique, déjà borné | selon la tâche | non (même service, quatre organisations) | MYRMIND | partiel : plafond existant ; les contradictions ne doivent jamais disparaître |
| `messages` | dynamique | une fois | TEAM, HIVE surtout | MYRMIND | non (instruction reçue) |
| `code` | dynamique, **97–99 % des prompts de travail** | **à chaque appel sur la tâche, en entier** | non | MYRMIND | **c'est la cible**, mais la vérification indépendante doit voir ce qu'elle juge |
| `history` (refus, résultat du contrôle du moteur, reprise) | dynamique | une fois par reprise | oui (reprise) | MYRMIND | non (le refus guide la réparation) |
| `skills` | statique par catalogue | à chaque appel hors vérification | non | MYRMIND | oui si non pertinent (déjà filtré par requête) ; faible volume |
| liste des fichiers du projet | semi-statique | à chaque appel ; ≤ 800 noms | non | MYRMIND | partiel ; faible ici, **croît avec le dépôt** |
| contexte du client (instructions de base, schéma, outils, raisonnement masqué) | statique | à chaque appel, ≈ 10 000 jetons médians | non | **client / fournisseur** | non observable en pièces (jamais deviné) |

**À ne jamais compresser ni retirer** (CORE et ADAPTIVE) : droits et permissions, critères obligatoires, valeurs critiques et unités, contradictions du wiki, refus à corriger, tout ce qui permet à un vérificateur indépendant de juger ce qu'on lui soumet. Les contenus récupérés restent non fiables ; un paquet ne devient jamais une seconde vérité canonique ; un fallback vers l'original reste obligatoire.

## 4. Optimisations candidates

Légende de la preuve : **E** exact (calculable sur les journaux ou par construction), **S** estimé (ordre de grandeur à partir des mesures), **X** nécessite une validation expérimentale. Poids : entrée fraîche 1, sortie 5, lecture cache 0,1.

| # | Mécanisme | Périmètre | Coût de fonctionnement | Potentiel | Risque | Complexité | Preuve |
|---|---|---|---|---|---|---|---|
| **1** | **Ordre stable des blocs** : instructions, objectif, brief, règles d'abord ; tâche et code ensuite ; refus, messages, wiki volatils en dernier, pour que le préfixe commun entre appels successifs couvre le code | adaptateur commun (4 organisations) | **nul** (même texte, autre ordre ; aucun appel) | borne haute **≈ 26 %** du pondéré (code ≈ 40 % de l'entrée fraîche ×0,9 si tout est lu en cache) ; réaliste **8–15 %** si le cache se déclenche pour la moitié (S) ; dépend du fournisseur (X) | faible : l'ordre peut modifier le comportement du modèle (qualité à comparer) ; le fournisseur peut ne pas accorder de rabais (ADAPTIVE : ne pas le supposer) | **faible** | E : préfixe commun en caractères entre deux appels, sous l'ancien et le nouvel ordre ; X : `cacheRead` observé |
| **2** | **Code à la demande pour les actions qui n'ont pas à le relire** : `reply`, `split`, `steer`, `decide` reçoivent la liste et les noms, et demandent les fichiers au besoin (le tour de lecture `read` existe) | TEAM (`reply`, 30 % de son entrée), DELEGATION (`split`, 13 %), HIVE | un tour de lecture quand le code est nécessaire = **un appel de plus (≈ 10 000 jetons fixes)** : rentable seulement si le code est nécessaire dans moins de ~50 % des cas | jusqu'à 30 % de l'entrée de TEAM et 13 % de DELEGATION dans les journaux (S) ; par appel : ≈ 11 600 jetons estimés de code évités | **moyen** : une réponse ou un découpage fait sans voir le code peut être faux ; effet sur la qualité à mesurer | faible à moyenne (une règle par action) | E : jetons de code évités par appel (composition) ; X : taux de lectures demandées, qualité |
| **3** | **Preuve de ce qui a changé entre révisions** : pour `repair` et `verify` à la révision ≥ 2, montrer en entier les fichiers modifiés et, pour les autres, empreinte + extrait ou renvoi | `repair`, `verify` des quatre organisations | faible (empreintes déjà dans les livraisons) | le plus gros gisement : 74 % de l'entrée de `verify`/`repair`/`reply` est à la révision ≥ 2 et 70–90 % des fichiers y sont identiques (S, en nombre de fichiers, pas en octets) | **élevé** : un vérificateur indépendant ne doit pas juger sur un résumé ; une régression dans un fichier « inchangé » doit rester détectable ; sans session reprise, le modèle n'a pas ce qu'on lui retire | moyenne à élevée | E : fichiers et octets inchangés par révision ; X : taux de faux « pass » et de régressions manquées, avec garde-fou (jamais pour la vérification finale d'une tâche critique) |
| 4 | **Liste des fichiers bornée par pertinence** (aujourd'hui jusqu'à 800 noms à chaque appel) | adaptateur commun | nul | négligeable sur 14 fichiers (206 caractères), proportionnel au dépôt ensuite (E par appel) | faible (le modèle ne voit plus un fichier qu'il aurait lu) | faible | E |
| 5 | **Catalogue de compétences à la demande** | adaptateur commun | nul | faible (170 caractères mesurés sur le témoin ; dépend du poste) | faible | faible | E |
| 6 | **Déduplication exacte** des messages et assertions | wiki, messages | faible | **≈ 0** mesuré (33/33, 14/14, 9/9 distinctes ; ~700 jetons de messages en tout) | — | — | E : n'en vaut pas la peine |
| 7 | **Compression extractive / synthèse cognitive** | wiki, historique | un appel de synthèse = ≈ 10 000 jetons fixes | wiki = 3–12 % de l'entrée estimée, déjà plafonné : le gain brut maximal (~5 %) ne couvre pas le coût d'un appel | élevé (ADAPTIVE : ne pas compresser droits, critères, unités, contradictions) | élevée | X ; **déconseillée** à ce stade |
| 8 | **Moins d'appels** (par exemple répondre sans appel quand un fait est déjà au wiki ; regrouper vérification et contrôle du moteur) | stratégies | variable | chaque appel évité ≈ 10 000 jetons fixes + son prompt (E) | élevé : touche aux stratégies (hors périmètre « mesurable et sans changer les stratégies » tant qu'`observe` n'a rien enregistré) | élevée | X |
| 9 | **Réduire le contexte du client** | backend Codex | nul | ≈ 10 000 jetons par appel, mais **déjà réduit** par les options de l'adaptateur ; le reste appartient au client | — | — | hors de portée de MYRMIND sans changer de client |

## 5. Rapport bénéfice / risque / coût de développement, et ce que l'audit recommande de retenir

1. **Candidate 1 (ordre stable)** : le meilleur rapport. Aucun appel, aucune perte d'information, complexité faible, mesurable exactement côté MYRMIND (préfixe commun) et côté fournisseur (`cacheRead`). Incertitude réelle : le fournisseur ne la récompense peut-être pas ; le contrôle expérimental est donc le critère.
2. **Candidate 2 (code à la demande)** : fort potentiel pour TEAM et DELEGATION, risque moyen et mesurable ; à n'engager qu'avec le garde-fou « tour de lecture » et une mesure du taux de lecture.
3. **Candidate 3 (delta entre révisions)** : le plus gros gisement, mais le seul qui touche à l'indépendance de la vérification. À instruire **après** 1 et 2, avec les garde-fous ci-dessus ; ne pas la placer dans le premier lot.
4. **Préalable** (hors candidates) : relever la composition réelle d'un journal avec le code courant dans les quatre organisations (les 19 journaux n'ont aucune composition) et trancher l'écart `decide` HIVE (§2.8). Cela suppose des appels réels : à décider.
5. À **écarter** : déduplication exacte (gain nul), compression/synthèse du wiki (coût d'un appel supérieur au gain), tout ce qui retire le noyau invariant.

**Principe de validation commun `off` → `observe` → `on`** (mode d'observation de #8, un mécanisme par candidate) :
- `off` : comportement actuel (référence, texte identique) ;
- `observe` : le mécanisme calcule ce qu'il ferait (préfixe commun prédit, jetons de code évités, fichiers inchangés) et le journalise comme recommandation **sans modifier le prompt** ; vérifier l'équivalence `off`/`observe` et comparer la prédiction au `cacheRead` ou au volume réellement observés ;
- `on` : même missions, mêmes graines, même modèle ; économies mesurées sur les jetons pondérés **par encodage** (`gain net = T référence − (T optimisé + T optimisation + T reprises induites)`), avec qualité (valeur vérifiée à trois niveaux, #9) et taux de reprise comme garde-fous : une économie qui augmente les reprises ou baisse la valeur vérifiée n'est pas une économie.

## 6. Limites de l'audit

- Journaux d'un moteur plus ancien (0.3.71/0.4.0), un modèle, un client, un essai par cellule ; pas de composition réelle ; les parts par classe des journaux sont des **estimations** (caractères / 4 ; l'écart déclaré/estimé est un écart, pas une mesure du client).
- Les parts de code (97–99 %) sont **exactes pour le code courant sur un espace de travail réel** mais construites avec un faux client ; elles ne disent ni le taux de relecture demandé par un vrai modèle, ni la qualité des réponses sans code.
- Les pourcentages de potentiel sont des bornes ou des ordres de grandeur, jamais des économies mesurées.
- Aucun appel réel n'a été fait ; la mission témoin et le faux client sont de la mesure de structure.

## Mise à jour du 20 décembre 2026 : l'écart du `decide` de HIVE (§2.8) est résolu

Le prompt du `decide` fait ≈ 750 caractères dans le moteur courant et ≈ 1 000 avec la brief, et le code de construction est le même qu'en 0.3.71 pour cette action (l'historique Git ne montre aucun changement de ce comportement). Les 43 000 à 50 000 caractères des journaux sont le **prompt final après un tour de lecture** : le modèle a demandé les fichiers du livrable (`read`) et l'adaptateur a fait un second tour de requête qui les porte (`promptChars` compte le prompt final). Reproduit sans appel réel, avec un faux client qui demande à lire : `promptChars` 47 054, 2 requêtes, 46 573 caractères de code. Les résumés journalisés du `decide` (« Source review covers the required model, validation, CLI… ») confirment que le modèle a relu le code. Ce n'est donc pas un défaut du prompt mais un comportement du modèle : il relève de l'issue #29 (besoins informationnels de l'action), et il ne retarde pas l'ordre des blocs (#28), qui en est indépendant.
