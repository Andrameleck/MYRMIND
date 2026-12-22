# Protocole de validation comparative des mécanismes `context` (#28) et `selection` (#29)

**Statut : version 4. Étape 0 et étape 1A exécutées (1A : résultat négatif dans les conditions testées, voir [la page de connaissance](../connaissance/sonde-cache-1a.md)). Les étapes 1B, 1C et 2 ne sont pas lancées : investigation suspendue.** · 22 décembre 2026 · issue #31 · banc : MYRMIND-BENCH (dépôt séparé, branche `adaptive-par-execution`).

**Version de référence du moteur** : MYRMIND 0.5.5, commit `9f3adba` (arbre propre), celui qui a servi à l'étape 0 et au plan de la sonde. **Pour chaque campagne, le commit exact du moteur est figé au lancement** : le plan et le manifeste de chaque run enregistrent version, commit et propreté de l'arbre ; un run lancé sur un autre commit n'entre pas dans la campagne.

Le principe scientifique est validé ; le budget et les étapes réelles ne le sont pas. Le protocole avance **par étapes, chacune devant son autorisation écrite et son budget propre** : un passage à une étape réelle n'est jamais acquis par la précédente.

## 1. Question et principe

Les deux mécanismes changent ce que voit le modèle sans changer la tâche. Aucun gain n'est mesuré à ce jour (`economy.claimed: false`). On ne dépense des jetons réels qu'après avoir établi, sans appel puis avec un nombre minimal d'appels, que le mécanisme peut avoir un intérêt.

| Mécanisme | Peut changer | Condition | Exposition connue |
|---|---|---|---|
| #28 `context` (ordre des blocs) | le **cache lu** (préfixe commun entre appels successifs) ; ni le volume, ni le contenu | le fournisseur récompense un préfixe stable et le déclare (`usage.cacheRead`) | tout appel après le premier d'une même tâche |
| #29 `selection` (code d'un `reply`) | le **volume d'entrée** d'un `reply`, au prix d'un tour de lecture si le modèle relit | action `reply`, code ≥ 20 000 caractères, demande qui ne nomme aucun fichier | 4 `reply` sur 81 appels cognitifs réels, tous TEAM (étape 0) |

## 2. Hypothèses

- **H28** : en `on`, la part de cache lu augmente et les jetons pondérés par run baissent, sans baisse de qualité ni hausse des reprises.
- **H29** : sur les appels exposés, le coût complet (prompt allégé + réponse + tours de lecture) est inférieur à la référence si le taux de lecture reste sous le point d'équilibre (≈ 0,44, estimation).
- **Nulle** : aucune différence au-delà de la dispersion. **Une absence de différence significative ne valide pas l'hypothèse nulle** : elle dit seulement que l'essai ne permet pas de conclure. Conclure à une équivalence exigerait une marge d'équivalence fixée d'avance et un effectif calculé pour elle (test d'équivalence) ; ce n'est pas l'objet du pilote.
- Interdit : conclure d'un seul run, additionner des jetons de fournisseurs différents, compter une économie qui dégrade la qualité ou augmente les reprises.

## 3. Étape 0 — sans aucun appel de modèle (exécutée le 22 décembre 2026)

Scripts : `scripts/audit/order-replay.mjs`, `scripts/audit/step0-journals.py` (lecture seule, aucun fournisseur), tests de `scripts/ci/test-context-order.mjs`, `test-context-selection.mjs`.

**0.1 Équivalence `off` / `observe`.** Rejeu de trois séquences d'appels d'une même tâche (produire/réparer/réparer ; produire/vérifier/réparer/vérifier ; produire/répondre/réparer) sur le code livré d'un run réel du banc (14 fichiers, 46 234 octets), avec un faux client : **10 appels sur 10 identiques octet pour octet** entre `off` et `observe`. Les tests existants le vérifient dans les quatre organisations.

**0.2 Préfixe commun prédit et obtenu.** Caractères communs avec l'appel précédent de la même tâche, ordre historique → ordre stable :

| Séquence | Appel | Historique → stable | Prévision d'`observe` = obtenu en `on` |
|---|---|---|---|
| produire, réparer, réparer | réparer rév. 2 / rév. 3 | 47 → 9 191 / 47 → 13 734 | oui, oui |
| produire, vérifier, réparer, vérifier | vérifier / réparer / vérifier | 75 → 46 627 / 47 → 13 719 / 75 → 46 642 | oui, oui, oui |
| produire, répondre, réparer | répondre / réparer | 58 → 46 610 / 47 → 13 719 | oui, oui |

Soit **7 prévisions exactes sur 7**. Sur des appels d'environ 47 000 caractères, l'ordre historique ne partage que 47 à 75 caractères avec l'appel précédent ; l'ordre stable en partage 9 000 à 46 000. Ce n'est **ni un cache ni un gain** : c'est la condition qu'un cache pourrait exploiter. Limite : séquences synthétiques sur du code réel (les refus et messages réels ne sont pas dans les journaux), mesure en caractères.

**0.3 Journaux réels (14 exécutions, 81 appels cognitifs, un fournisseur et un modèle : `gpt-6.1-sol` via le client Codex, ordre historique).**

- *Exposition à #29* : 4 appels `reply` sur 81, **tous en TEAM** (0 en SOLO, DELEGATION et HIVE), les 4 au-dessus de 20 000 caractères. Les autres conditions de la politique (demande qui ne nomme rien) restent à établir : le texte des messages n'est pas dans les journaux.
- *Convention de comptabilisation* (`adapters/backends/codex.mjs`) : pour le client Codex, `input` du moteur est l'entrée **fraîche** (`input_tokens` − `cached_input_tokens` − cache écrit) et `cacheRead` est à part ; entrée totale = `input` + `cacheRead` + `cacheWrite`. La part de cache se lit donc `cacheRead / (input + cacheRead)`. (Une première version de cette page divisait par `input` seul et surestimait la part.)
- *Cache lu déjà observé en ordre historique* (valeurs **déclarées** par le client, 81 appels) : **19,2 %** de l'entrée totale pour les appels suivants d'un même agent sur une même tâche (22,6 % des réparations, 21,2 % des vérifications), **15,5 %** pour le premier appel d'un agent sur une tâche (hors premier de la mission), **4,5 %** pour le tout premier appel d'une mission.
- *Premiers appels, deux choses à ne pas confondre.* Le cache au premier appel d'un **agent** vient surtout d'un partage à l'intérieur d'un même run (d'autres agents ont déjà envoyé le même début de prompt) : il ne dit rien d'une contamination entre runs. Pour les 14 **premiers appels de mission**, 12 n'ont **aucun** cache lu ; 2 (les deux du palier 1) en ont un bloc (4 352 et 4 480 jetons, une valeur constante qui se retrouve sur d'autres appels : le début fixe du client). **Une contamination entre runs n'est donc ni démontrée ni exclue** ; la sonde 1A la mesure, et 1B isole les runs par ce qu'elle aura établi.
- *Variance entre répétitions identiques* : **inestimable** à partir des journaux (14 cellules, aucune répétée). On ne la reconstruit pas à partir de missions différentes : elle sera mesurée à l'étape 1B, entre répétitions identiques seulement.

**0.4 Banc.** MYRMIND-BENCH peut désormais fixer `adaptive` par exécution (une variante par bras, enregistrée dans le manifeste, refus de `differential: on`) : 60 tests du banc passent avec le vrai moteur et le fournisseur de substitution, dont un qui vérifie que `context: on` atteint le moteur. Le banc ne lisait que le schéma de journal 6, alors que le moteur écrit le 7 (colonnes ajoutées à `observations`, table `events` inchangée) : les schémas 6 et 7 sont acceptés.

**Critère de passage à l'étape 1A** : atteint pour #28 (le préfixe gagne nettement, prévision exacte). Pour #29 : exposition faible, voir §8.

## 4. Étape 1A — comportement réel du cache fournisseur (nombre minimal d'appels)

> **Exécutée le 22 décembre 2026 (15 appels réussis, 397 423,6 jetons pondérés déclarés sur 400 000). Résultat négatif dans les conditions testées : aucun cache attribuable au contenu, aucun effet de l'ordre stable. Résultats, valeurs par appel, écarts d'estimation, limites et empreintes des données brutes : [sonde-cache-1a.md](../connaissance/sonde-cache-1a.md).** Le texte ci-dessous est le protocole tel qu'il a été figé avant l'exécution ; il n'a pas été modifié après coup, sauf cette note et les corrections signalées.

*Autorisation et budget propres.* Question : le fournisseur déclare-t-il un cache sur un préfixe répété, combien de temps persiste-t-il, un ordre stable des blocs le rend-il plus profitable, et une ligne unique en tête de prompt isole-t-elle un groupe d'appels des autres ?

**Résultat négatif.** Une absence de cache déclaré, ou l'absence d'effet de l'ordre, est un résultat négatif **dans les conditions testées** : ce fournisseur, ce client, ce modèle et cet effort, cette taille de prompt (≈ 47 000 caractères) et cette date. Elle ne réfute pas H28 en général : elle l'écarte pour ce chemin d'accès et arrête l'investissement réel sur lui, rien de plus.

**Outil** : la sonde du banc (`probe/`, `docs/sonde-cache.md` du banc), développée et testée **avec un fournisseur simulé seulement** (73 tests du banc passent, dont 13 pour la sonde ; quatre garde-fous cassés à dessein sont détectés). Elle passe par le véritable chemin d'accès (le backend `codex` du moteur, connexion par abonnement propre à MYRMIND), refuse tout appel sans autorisation écrite, tout accès par clé ou repli, tout départ hors des portes de quota ; elle ne relance jamais, s'arrête sur un échec, une absence de données d'usage, un plafond ou une interruption, conserve les valeurs brutes déclarées, les empreintes des prompts, les préfixes communs et les délais réellement écoulés.

**Plan exact** (15 appels, `node probe/plan.mjs protocols/sonde-cache-1a.json`) ; chaque groupe a sa propre première ligne, vérifiée : deux groupes partagent au plus 23 caractères.

| Groupe | Appels | Délai (depuis la FIN de l'appel froid) |
|---|---|---|
| paire 0 | froid, chaud | 0 s |
| isolation | même corps, autre première ligne | juste après la paire 0 |
| paires 600, 1 800, 3 600 | froid puis chaud | 600, 1 800, 3 600 s (appels froids d'abord, chauds à l'échéance) |
| bras historique, bras stable | 3 appels enchaînés chacun (produire, réparer, réparer) | 0 s ; ordre des bras tiré au sort (graine) |

Aucun délai n'est **supposé** : ceux qui s'écoulent vraiment sont enregistrés. Durée : ≈ 1 h 10, presque toute en attente, car les attentes des trois paires se recouvrent.

**Provenance des chiffres de consommation** (à ne pas confondre) :
- *estimé* : le plafond du plan. Un appel coûte au pire ≈ 24 400 jetons pondérés (≈ 12 300 pour le prompt, ≈ 10 600 pour les instructions ajoutées par le client, déduites du palier 0, 1 500 pour une sortie courte de 300 jetons, pondérée ×5) ; 15 appels : **366 166 jetons pondérés si rien n'était mis en cache**. Le client ajoute ses instructions à chaque appel : une première estimation de ce protocole, 180 000 jetons, l'avait omis et est **corrigée** ;
- *simulé* : tout ce que produisent les tests de la sonde (fournisseur simulé, horloge accélérée) : aucune valeur réelle ;
- *déclaré* : ce que le client rapportera pendant un essai réel ; seul chiffre qui comptera.
Un appel qui ne déclare rien est compté au plafond du plan et marqué « estimé » ; les consommations partielles d'un appel échoué comptent quand le client les déclare.

**Budget demandé** : **plafond de 400 000 jetons pondérés et 20 appels**, attendu entre 200 000 et 300 000 si le cache fonctionne. Démarrage seulement sous 50 % de la fenêtre de 5 h et 75 % de l'hebdomadaire, comptes illisibles = pas de départ ; aucun paiement à l'usage, aucun repli, aucune relance.

*Décision prévue* (appliquée : le cache de contenu n'a pas été déclaré, l'investissement réel sur ce chemin d'accès s'arrête) : si le cache n'est pas déclaré ou ne dépend pas de l'ordre, l'investissement réel sur ce chemin d'accès s'arrête (résultat négatif, voir ci-dessus). Sinon l'étape 1B est proposée, avec les délais et l'isolation mesurés et non supposés.

## 5. Étape 1B — petit pilote exploratoire (8 à 12 missions, comparaisons appariées)

*Autorisation et budget propres, seulement après 1A.* Facteur : `context` ∈ {`off`, `on`} (deux variantes du banc). `observe` n'est pas rejoué en réel (équivalent à `off`, étape 0).

- **Cellule unique** : `feature-development`, TEAM, `gpt-6.1-sol` effort `low`, modalité gérée, routage fixe, sessions sans état, wiki vide, mêmes plafonds, même commit de MYRMIND (arbre propre). Les missions de ce scénario font 3 à 4 appels en TEAM et DELEGATION (≈ 55 000 à 60 000 jetons pondérés par run au palier 0 bis) : l'exposition à l'ordre est modeste, ce que le pilote doit révéler, pas masquer.
- **Plan** : **5 paires = 10 missions**, une paire par bloc, l'ordre des deux bras tiré au sort dans chaque bloc (graine fixée). Les cinq répétitions d'un même bras sont des **répétitions identiques** : c'est elles, et elles seules, qui donnent la dispersion.
- **Isolement entre runs** : fixé par 1A (délai mesuré, ligne unique en tête si elle isole), pas par une valeur supposée. Le cache lu du **premier appel de chaque run** est rapporté ; un run dont le premier appel lit du cache est marqué, et l'analyse est donnée avec et sans.
- **Budget estimé** : 10 × 60 000 ≈ **600 000 jetons pondérés attendus ; plafonds : 90 000 jetons et 12 appels par run, 900 000 jetons et 120 appels pour l'étape**.
- Sortie : taille d'effet et intervalle **exploratoires**, dispersion entre répétitions identiques, taux d'acceptation, aucune décision d'activation.

## 6. Étape 1C — dimensionnement de la campagne de validation

Aucun appel. À partir de l'écart-type observé des différences appariées (1B), calcul du nombre de paires nécessaires pour détecter un effet de 10 % avec une puissance de 80 % et un risque de 5 %, et pour une marge d'équivalence éventuelle. Le résultat est une proposition de campagne **avec son budget**, soumise à une autorisation distincte. Si l'effectif requis est disproportionné, la conclusion est « non démontrable à un coût raisonnable », ce qui est un résultat.

## 7. Mesures et règles de décision (fixées avant les essais)

**Contrôle d'intégrité des bras.** Deux notions à ne pas confondre : (a) *à état identique*, le volume du prompt est le même dans les deux bras (même contenu, autre ordre) : contrôlé sur le **premier appel de chaque mission**, avant que le comportement du modèle n'ait pu diverger, et sur les rejeux de l'étape 0 ; un écart arrête l'analyse. (b) Le **volume total d'une mission** peut différer entre bras, parce que le modèle peut demander des lectures, produire d'autres réparations ou vérifier un autre nombre de fois : c'est une **réponse mesurée**, pas un contrôle.

**Réponse principale (#28)** : jetons pondérés du moteur **par run, tous les appels compris**, par fournisseur (jamais additionnés entre encodages). Mécanisme : préfixe commun (caractères, exact), cache lu déclaré (jetons), entrée fraîche déclarée. Garde-fous : qualité objective sur 95 points, exigences fondamentales, tâche acceptée oui/non, tours de réparation, appels cognitifs, durée, interventions humaines (0).

**Missions échouées et « coût par tâche acceptée ».** Aucun run n'est retiré. Le coût d'un run échoué compte tout entier. Définitions :
- *coût par run* (réponse principale) : tous les runs, acceptés ou non (analyse en intention de traiter) ;
- *coût par tâche acceptée* d'un bras = somme des jetons pondérés de **tous** les runs du bras ÷ nombre de runs acceptés du bras (les échecs au numérateur) ; indéfini si aucun run n'est accepté, rapporté tel quel ;
- *analyse sur les paires où les deux runs sont acceptés*, présentée à côté, jamais seule ;
- *taux d'acceptation* comparé à part : s'il diffère entre bras, aucun gain de coût n'est déclaré, quelle que soit la réduction des jetons ; un run échoué par défaut d'infrastructure (quota, panne), distinct d'un échec de la mission, est rapporté et analysé avec et sans, selon les règles d'arrêt du banc.

**Deux seuils distincts.** Le **seuil d'intérêt pratique** (réduction médiane appariée ≥ 10 % des jetons pondérés) dit si l'effet vaudrait la peine ; la **signification statistique** (intervalle bootstrap à 95 %, graine fixée, qui exclut zéro) dit si l'effet est distinguable de la dispersion. Aucun des deux ne tient lieu de l'autre :

| Intérêt pratique (≥ 10 %) | Intervalle excluant 0 | Qualité non dégradée (≤ 5 points sur 95, exigences fondamentales satisfaites dans les deux bras), reprises non accrues | Conclusion |
|---|---|---|---|
| oui | oui | oui | **gain établi dans les conditions testées** |
| oui | non | oui | **prometteur, non établi** : dimensionner (1C), pas activer |
| non | oui | oui | effet réel mais sans intérêt pratique |
| non | non | — | non concluant ; ce n'est pas une équivalence |
| quel que soit | quel que soit | non | **échec** : la qualité ou les reprises se dégradent, même avec moins de jetons |

Le pilote 1B reste exploratoire : à 5 paires, aucune ligne du tableau n'est une décision. Toute activation par défaut est une décision distincte de la personne.

## 8. Étape 2 — validation de la sélection du contexte (#29), si l'exposition le justifie

Exposition mesurée à l'étape 0 : 4 `reply` sur 81 appels, tous TEAM, soit 5 % des appels ; DELEGATION et HIVE n'en ont pas dans ces journaux (la politique y est couverte par des tests de décision, pas par des mesures). Un essai de missions ordinaires n'aurait donc presque aucun appel exposé. Étape 2 seulement si une exposition suffisante est établie, sur un scénario qui provoque des `reply` (un sous-agent bloqué, une question sur le code) :

- Facteur `selection` ∈ {`off`, `on`} ; organisations TEAM et DELEGATION ; **10 répétitions identiques par cellule**. Le plan entièrement croisé est de 2 organisations × 2 bras × 10 répétitions = **40 runs** (et non 20) ; budget à calculer à partir de l'étape 1B et de l'exposition mesurée, **sous autorisation distincte**.
- Mesures : coût complet de chaque `reply` exposé (prompt allégé, réponse, tours de lecture, restauration), taux de lecture, qualité de la réponse jugée à l'aveugle ; unité d'analyse : l'appel exposé, avec le run comme regroupement.
- Si les appels exposés sont trop rares, la conclusion est « sans effet mesurable sur ces missions », pas « validé ».

## 9. Récapitulatif des étapes et des autorisations

| Étape | Appels réels | Budget demandé (plafond) | Autorisation |
|---|---|---|---|
| 0 | non | aucun | exécutée |
| 1A | 15 (plafond 20) | 400 000 jetons pondérés (plafond théorique du plan : 366 166) | **exécutée** (397 423,6 déclarés) |
| 1B | 10 missions (plafond 120 appels) | 900 000 jetons pondérés | **non lancée, suspendue** |
| 1C | non | aucun | non lancée (sans objet sans 1B) |
| 2 | à calculer | à calculer | non lancée : exposition faible, aucune campagne sans justification d'intérêt pratique |

Aucune étape n'autorise la suivante. Quota : démarrage sous 50 % (fenêtre de 5 h) et 75 % (hebdomadaire), pause à 90 %, aucun paiement à l'usage, aucun repli, aucune relance automatique ; règles d'arrêt du banc inchangées.

## 10. Garanties de conduite

- Aucun appel réel avant l'autorisation écrite de la personne (fichier d'autorisation du banc, jamais livré par défaut) ; plan et estimation présentés avant.
- Données hors de portée : chaque run a son `MYRMIND_HOME`, sa configuration et sa copie de projet, hors du dépôt ; aucune lecture de `~/.codex` ni de `~/.claude`.
- Traçabilité de chaque run : version, commit exact et propreté de l'arbre, mécanismes ADAPTIVE et leur mode, modèle, fournisseur, effort, graine, empreintes ; métadonnées des essais passés jamais réécrites.
- Journaux sans identifiants ; résultats dans le dépôt du banc.

## 11. Limites annoncées

- Un modèle, un effort, un fournisseur : aucune généralisation à Claude ni à d'autres modèles. Le client Claude gère son propre cache : l'effet de #28 y est incertain et demanderait sa propre sonde 1A.
- Le cache du fournisseur est hors de notre contrôle et peut varier avec la charge et l'heure. Un résultat négatif de 1A vaut pour les conditions testées, pas pour le fournisseur en général.
- La sonde envoie ≈ 47 000 caractères ; les missions de `feature-development` en envoient ≈ 14 000 : l'effet y serait plus faible, et le scénario de 1B devra être choisi en conséquence.
- Préfixe en caractères, cache en jetons déclarés : deux unités distinctes. Les requêtes internes du client Codex ne sont pas observables.
- `differential` (#30) n'est pas comparé : aucun fournisseur réel ne déclare la conservation du contexte.

## 12. Protocole distinct, à prévoir ensuite (hors #31, ne retarde pas #28)

Comparaison du coût propre de l'orchestration et de son bénéfice net, à qualité comparable : client **natif** (Claude Code, Sonnet effort bas) ; **MYRMIND SOLO** avec le même modèle et le même effort, optimisations éteintes ; **MYRMIND SOLO** avec les optimisations validées. Équivalent pour Codex. Questions de conception à régler : mêmes tâches, outils et permissions équivalents, mémoire et sessions, modalité native contre gérée, mesure du surcoût (SOLO éteint − natif) et du bénéfice net (SOLO optimisé contre natif). Suivi : issue #58, protocole de conception dans [protocole-comparaison-natif-58.md](protocole-comparaison-natif-58.md).

## 13. Bilan des critères d'acceptation de #31 et stratégie de clôture (22 décembre 2026)

Critères de l'issue, un par un :

| Critère d'acceptation | État | Preuve |
|---|---|---|
| Protocole écrit (`docs/connaissance/`) | **satisfait** | ce document (`docs/idees/`) et sa synthèse `docs/connaissance/sonde-cache-1a.md` ; version 4 |
| Rapport reproductible sur journaux | **satisfait** | `scripts/audit/step0-journals.py`, `journals-input.py` : lecture seule, rejouables |
| Comparaison `off` / `observe` automatisée | **satisfait** | tests de `scripts/ci/test-context-order.mjs` (mêmes prompts, quatre organisations) ; rejeu d'étape 0 : 10 sur 10 identiques à l'octet |
| Premier rapport d'ordre des blocs sur simulation | **satisfait** | `scripts/audit/order-replay.mjs` : préfixe prédit = obtenu, 7 sur 7 |
| Limites énoncées | **satisfait** | §11 et page de connaissance |
| Proposition : comparaison réelle `off` contre `on` (gain net, volume / préfixe / pondérés) | **résultat négatif** pour #28 sur le chemin d'accès testé (sonde 1A) ; **non évaluée** pour #29 |
| Garde-fous : qualité (valeur vérifiée) et reprises | **non évalués** : sans effet de cache, la comparaison de qualité n'a pas été engagée |
| Répétitions pour la dispersion | **non évaluées** : une seule exécution de la sonde ; variance entre répétitions identiques inestimable |
| Invariant : aucune économie annoncée sans mesure | **respecté** : `economy.claimed: false`, aucun gain déclaré |

**Travaux reportables** : (1) comparaison native contre MYRMIND SOLO : issue #58 (priorité, protocole de conception ci-joint) ; (2) réévaluation de #28 si une autre modalité d'accès (sessions persistantes, autre fournisseur, client Claude) change la donne : à rouvrir sur justification, nouvelle sonde 1A avec son budget ; (3) #29 : exposition de 4 `reply` sur 81 appels, tous en TEAM ; aucune campagne réelle sans justification d'intérêt pratique (par exemple, des missions qui provoquent réellement des `reply`) ; (4) les deux valeurs de cache élevées des journaux (6 784 et 19 712 jetons) restent non expliquées : analyse de journaux seule, sans appel.

**Stratégie de clôture scientifique proposée** (la décision de clôture appartient à la personne) : clôturer #31 en **résultat négatif documenté** plutôt que « validation » : (a) l'outillage et les contrôles sans appel sont livrés et satisfont les critères ; (b) la question économique de #28 reçoit une réponse négative bornée aux conditions testées ; (c) #29 est déclarée « non évaluée, faible exposition » avec le critère de réouverture ci-dessus ; (d) aucun mécanisme n'est présenté comme économiquement validé, tous restent désactivés par défaut. Les issues #28 et #29 sont déjà closes sur leur implémentation : leurs textes d'hypothèse d'économie restent des estimations non confirmées, ce que la page de connaissance dit.
