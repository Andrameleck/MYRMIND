# Protocole de validation comparative des mécanismes `context` (#28) et `selection` (#29)

**Statut : proposé, à valider avant tout appel réel** · 22 décembre 2026 · issue #31 · MYRMIND 0.5.4 (commit de `dev` à figer au lancement) · banc : MYRMIND-BENCH (dépôt séparé).

## 1. Question et principe

Les deux mécanismes changent ce que voit le modèle sans changer la tâche. Aucun gain n'est mesuré à ce jour (`economy.claimed: false`). Le protocole sépare ce qui se calcule sans appel de ce qui exige des appels réels, et ne passe au réel que si l'étape sans appel le justifie.

Ce que chaque mécanisme peut changer, et par quoi :

| Mécanisme | Peut changer | Condition | Exposition connue |
|---|---|---|---|
| #28 `context` (ordre des blocs) | le **cache lu** (préfixe commun entre appels successifs) ; ni le volume, ni le contenu | le fournisseur récompense un préfixe stable et le déclare (`usage.cacheRead`) | tout appel après le premier d'une même tâche |
| #29 `selection` (code d'un `reply`) | le **volume d'entrée** d'un `reply`, au prix d'un tour de lecture si le modèle relit | action `reply`, code ≥ 20 000 caractères, demande qui ne nomme aucun fichier | **4 appels** sur 19 journaux, tous TEAM |

Conséquence : #28 est comparable sur des missions ordinaires ; #29 n'a presque aucune exposition sur des missions ordinaires, donc son évaluation passe d'abord par la mesure de l'exposition, pas par un comparatif de missions.

## 2. Hypothèses (réfutables ; un résultat nul est un résultat)

- **H28** : en `on`, la part de cache lu augmente et les jetons pondérés par tâche acceptée baissent, sans baisse de qualité ni hausse des reprises. Nulle si le fournisseur ne rend pas l'ordre rentable (le client Claude gère son propre cache ; l'effet y est incertain, celui de Codex/OpenAI est un cache de préfixe automatique).
- **H29** : sur les appels exposés, le coût complet (prompt allégé + réponse + tours de lecture) est inférieur au coût de référence si le taux de lecture reste sous le point d'équilibre (≈ 0,44, estimation).
- **H0** : aucune différence au-delà de la dispersion entre répétitions. Elle est conservée si l'intervalle de la différence contient zéro.
- Interdit : conclure d'un seul run, additionner des jetons de fournisseurs différents, compter une économie qui dégrade la qualité ou augmente les reprises.

## 3. Étape 0 — sans aucun appel de modèle (à faire d'abord)

1. **Équivalence** : `off` et `observe` envoient exactement le même texte (test automatisé, quatre organisations, deux fournisseurs factices). Une différence arrête le protocole.
2. **Rejeu des journaux existants** (palier 0, 0 bis, 1 et essais : prompts journalisés) : préfixe commun prédit en ordre historique et en ordre stable ; nombre et part des appels exposés à #29 par organisation et par action. Livrable : tableau d'exposition et préfixe prédit.
3. **Puissance** : écart-type du coût pondéré entre runs identiques, tiré des journaux existants, pour dimensionner le nombre de répétitions de l'étape 1.
4. **Prérequis du banc** : le lanceur de MYRMIND-BENCH ne sait pas fixer `adaptive` par exécution. Il faut soit l'écrire dans la configuration de projet de chaque copie (clé `adaptive`, sans modifier le moteur), soit ajouter un facteur au lanceur. Modification du dépôt du banc : **à autoriser séparément**.

Critère de passage à l'étape 1 : le préfixe prédit gagne nettement en ordre stable (sinon H28 est réfutée sur le papier) et l'étape 0 donne un nombre de répétitions réaliste.

## 4. Étape 1 — pilote réel de #28

- **Facteur** : `context` ∈ {`off`, `on`}. `observe` n'est pas rejoué en réel : il est équivalent à `off` (étape 0).
- **Tout le reste figé** : même modèle, même effort, accès et modalité, routage fixe, sessions sans état, wiki vide, mêmes permissions, mêmes plafonds, même commit de MYRMIND (arbre propre).
- **Modèle** : `gpt-6.1-sol`, effort `low`, abonnement Codex avec la connexion propre à MYRMIND (comme aux paliers précédents), aucun repli payant, aucune relance automatique. Un second fournisseur (Claude) n'est ajouté que sur autorisation distincte, et lu séparément.
- **Tâches comparables** : `feature-development` (≈ 15 000 à 25 000 jetons pondérés par run observés aux paliers 0 et 0 bis) et `simple-fix`, ensuite `complex-maintenance` si l'étape 1 est concluante. Les applications complètes sont exclues du pilote (≈ 340 000 à 770 000 jetons par run).
- **Organisations** : TEAM et DELEGATION (plusieurs appels par tâche, donc un préfixe à réutiliser). SOLO sert de témoin : très peu d'appels, effet attendu nul. HIVE n'est pas inclus (instabilité connue, issue #37).
- **Plan** : 2 tâches × 2 organisations × 2 bras × 5 répétitions = **40 runs**, par blocs de répétition, ordre des deux bras tiré au sort à l'intérieur de chaque bloc (graine fixée), appariement par tâche, organisation et bloc. Un run de SOLO par bras et par tâche en témoin : 4 runs.
- **Contamination par le cache du fournisseur** : le début du prompt est identique d'un run à l'autre (même projet de départ) ; un run peut profiter du cache du précédent. Parades : ordre aléatoire, au moins 30 minutes entre deux runs du même fournisseur, et contrôle du premier appel de chaque run (cache lu > 0 : run marqué « contaminé », rapporté, analysé avec et sans). L'ajout d'une ligne unique par run en tête du prompt est à étudier à l'étape 0, car elle ne doit pas changer l'ordre étudié.

## 5. Étape 2 — exposition et pilote de #29

1. Mesurer l'exposition réelle au rejeu (étape 0) et dans le pilote de l'étape 1 (mode `observe` possible sans coût : le texte est identique à `off`). Si moins de 5 appels exposés par bras pour 40 runs, **conclure que #29 n'a pas d'effet mesurable sur ces missions**, ce qui est un résultat.
2. Sinon, une expérience dédiée sur scénario qui provoque des `reply` (sous-agent bloqué, question sur le code), `selection` ∈ {`off`, `on`}, TEAM et DELEGATION, 10 répétitions par bras. Mesures : coût complet de chaque `reply` exposé, taux de lecture, qualité de la réponse (jugement à l'aveugle, comme aux paliers précédents). Ce volet n'est lancé que sur autorisation séparée.

## 6. Mesures

- **Réponse principale (#28)** : jetons pondérés du moteur par tâche acceptée, par fournisseur (jamais additionnés entre encodages).
- **Mécanisme** : préfixe commun (caractères, exact), cache lu déclaré (jetons), entrée fraîche déclarée, volume transmis (doit être identique : contrôle d'intégrité du bras).
- **Garde-fous** : qualité objective sur 95 points (évaluateurs du banc), exigences fondamentales toutes satisfaites, tâche acceptée oui/non, tours de réparation et reprises, appels cognitifs, durée, intervention humaine (0 par construction).
- **Inconnu = `null`**, jamais 0. Valeurs simulées toujours signalées. Tout run interrompu ou en erreur est conservé et rapporté ; aucun n'est retiré après coup.

## 7. Règles de décision (fixées avant les essais)

- **Gain déclaré** si, par paires : la médiane de la réduction des jetons pondérés est ≥ 10 %, l'intervalle bootstrap à 95 % (graine fixée) exclut zéro, la qualité ne baisse pas de plus de 5 points sur 95 avec toutes les exigences fondamentales satisfaites dans les deux bras, et les reprises n'augmentent pas.
- **Échec déclaré** si la qualité ou les reprises se dégradent, même avec moins de jetons.
- **Non concluant** sinon ; on ne conclut pas à l'équivalence avec 5 répétitions. Les écarts sont rapportés comme exploratoires. Une suite à 10 répétitions n'est proposée que si l'intervalle est étroit et proche du seuil.
- L'étape 1 n'autorise que ce qu'elle mesure : aucune activation par défaut n'est proposée sur la base du pilote. Toute activation par défaut est une décision distincte de la personne.

## 8. Budget maximal proposé (plafonds, jamais des objectifs)

Estimations tirées des paliers 0, 0 bis et 1 (à recalculer à l'étape 0) :

| Poste | Runs | Plafond par run | Plafond du poste |
|---|---|---|---|
| Étape 1 : pilote #28 (4 cellules × 2 bras × 5 + 4 témoins SOLO) | 44 | 60 000 jetons pondérés, 12 appels | **2 640 000 jetons pondérés, 528 appels** |
| Étape 2 : pilote #29 (si exposition suffisante, autorisation distincte) | 20 | 80 000, 15 appels | 1 600 000, 300 appels |
| Extension : application complète, TEAM, 2 bras × 3 répétitions (autorisation distincte) | 6 | 900 000, 40 appels | 5 400 000, 240 appels |

- Plafond global de l'étape 1 : **2,64 M de jetons pondérés** (soit environ 1,5 fois ce qu'a coûté le palier 1 entier, 1,73 M). Une seule autorisation couvre l'étape 1 et rien d'autre.
- Quota : démarrage seulement sous 50 % de la fenêtre de 5 h et 75 % de la fenêtre hebdomadaire, comme aux paliers précédents ; pause si 90 % est approché ; aucun paiement à l'usage ni bascule vers une clé d'API ; jetons non facturés en argent (abonnement) : le coût monétaire reste inconnu, non nul.
- Règles d'arrêt du banc inchangées : un échec de mission continue ; sécurité, quota, budget global, consommation anormale, intégrité des données arrêtent ; rien n'est relancé ni corrigé en cours de campagne ; reprise seulement sur confirmation.

## 9. Garanties de conduite

- Aucun appel réel avant l'autorisation écrite de la personne (fichier d'autorisation du banc, jamais livré par défaut) ; plan et estimation présentés avant.
- Données de la personne hors de portée : chaque run a son `MYRMIND_HOME`, sa configuration et sa copie de projet, hors du dépôt ; aucune lecture de `~/.codex` ni de `~/.claude`.
- Traçabilité de chaque run : version, commit exact et propreté de l'arbre, mécanismes ADAPTIVE et leur mode, modèle, fournisseur, effort, graine, empreintes du projet de départ ; métadonnées des essais passés jamais réécrites.
- Journaux sans identifiants. Résultats dans le dépôt du banc, pas dans celui de MYRMIND.

## 10. Limites annoncées

- Un modèle, un effort, un fournisseur : aucune généralisation à Claude ni à d'autres modèles.
- Pilote : puissance limitée ; effets inférieurs à la dispersion non détectables.
- Le cache du fournisseur est hors de notre contrôle et peut varier avec la charge et l'heure.
- Préfixe mesuré en caractères, cache en jetons déclarés : ce sont deux unités distinctes.
- Les requêtes internes du client Codex ne sont pas observables.
- `differential` (#30) n'est pas comparé : aucun fournisseur réel ne déclare la conservation du contexte.
