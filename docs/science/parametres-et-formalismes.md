# Formalismes et paramètres : inventaire (D3, première étape)

Statut : **inventaire vérifié dans le code de `dev`** (0.6.0 + #82 en attente), non une validation scientifique. Aucune campagne de calibration ni d'analyse de sensibilité n'est lancée. Les références renvoient à `references.bib` ; le niveau de consultation (F/A/M/B/N) de chaque source est dans ce fichier : **aucune section scientifique n'est finalisée sur une source de niveau M ou inférieur** (voir `founding-documents-references.md`).

## 1. Niveaux de distinction utilisés

| Niveau | Question |
|---|---|
| Concept scientifique | quelle idée, de quelle source consultée ? |
| Formalisme | quelle forme mathématique ? |
| Adaptation | comment est-elle transposée à des agents LLM ? |
| Paramètre | quelle constante, quelle échelle ? |
| Choix numérique | quelle valeur par défaut ? |
| Hypothèse | qu'est-ce qui est supposé sans preuve ? |
| Observation / validation | qu'a-t-on mesuré, où ? |

**Règle** : une constante n'est pas une valeur optimale. Sans justification scientifique directe, elle est classée **choix d'ingénierie**, **hypothèse** ou **valeur provisoire**. Les valeurs initiales de HIVE sont déclarées « non calibrées » dans le code (`strategies/hive/profiles.mjs`).

## 2. Inventaire par mécanisme

Colonnes : **E** équation implémentée · **P** paramètres et valeurs par défaut · **S** source du concept (jamais d'une valeur) · **C** classification · **V** validation connue.

### 2.1 HIVE — réceptivité (seuil de réponse)
- **Fonction** : `receptivity(stimulus, threshold)` dans `strategies/hive/agent.mjs` ; forme **exacte** `r = s² / (s² + θ²)` (exposant `EXPONENT = 2`).
- **Variables** : `s` = max des signaux de la classe (urgence, opportunité, exploration, incertitude, erreur, maintenance) pour les candidats de cette classe ; `θ` = seuil de la classe dans le profil de l'agent. Échelle sans unité.
- **Domaine mathématique** : `s ≥ 0`, `θ ≥ 0`. Cas limites : `s = 0, θ > 0` → `r = 0` ; `s = θ > 0` → `r = 0,5` ; `s > 0, θ = 0` → `r = 1` ; `s = θ = 0` → indéfini (`0/0`, en JavaScript `NaN`) ; `r ∈ [0, 1]`, croissante en `s`, décroissante en `θ`.
- **Domaine opérationnel dans MYRMIND (vérifié par lecture du code)** : les seuils ne proviennent que de `CATALOGUE` (`strategies/hive/profiles.mjs`) : valeurs de 0,2 à 0,75, aucune valeur nulle ; aucun chemin de configuration utilisateur des seuils n'a été trouvé (recherche dans `core/`, `app/`, `strategies/`). Les signaux sont bornés à `[0, 1]` (dépôt cumulé plafonné à 1). Le cas `θ = 0` n'est donc pas accessible aujourd'hui ; `s = 0` l'est (aucun signal), il donne `r = 0`. Une future adaptation des seuils (désactivée dans cette version) devrait garantir `θ > 0`.
- **Paramètres** : seuils par profil (`generalist` 0,5 partout ; `explorer` 0,2 en exploration ; `builder` 0,2 en construction ; `verifier` 0,2 en vérification ; `archivist` 0,2 en wiki ; 0,45–0,75 ailleurs).
- **Source du concept** : le document fondateur HIVE (p.10) présente la fonction comme inspirée du modèle de seuil de réponse de Theraulaz, Bonabeau & Deneubourg (1998). **Le passage exact de la publication n'a pas été vérifié** : la formule n'est pas attribuée à la publication.
- **Classification** : concept = seuil de réponse (bio-inspiré) ; forme sigmoïde d'exposant 2 = adaptation, justification à établir ; valeurs de seuils = **valeurs provisoires** (« non calibrées » dans le code). Validation : tests de forme (`test-hive-core`), aucune calibration.

### 2.2 HIVE — utilité et choix de l'action
- **E** : `U = Σ w_k·signal_k + β·fit − α·cost − μ·risk + ξ·novelty` ; tirage softmax sur les candidats ouverts **et le repos** (utilité 0), température `profile.temperature` (`agent.mjs`).
- **P** : `β = 0,5`, `α = 0,4`, `μ = 0,2`, `ξ = 0,1` ; poids de signaux `{urgency .4, opportunity .6, exploration .3, uncertainty .4, error .7, activity −.9, validation −.5, failure −.3, maintenance .3}` ; température `0,3`.
- **Fonctions** : `utility` et `choose` (`strategies/hive/agent.mjs`) ; probabilité d'agir `activationProbability` (même fichier, dérivée des mêmes grandeurs : produit de Bernoulli sur les classes ouvertes, puis softmax avec le repos). Forme **exacte**, pas un résumé.
- **Variables et signes** : `signal_k ∈ [0,1]` ; poids positifs pour urgence, opportunité, exploration, incertitude, erreur, maintenance (attirent) ; négatifs pour activité (−0,9, prévue pour inhiber ce qui est déjà pris en charge, mais toujours nulle sur les candidates : [étude](etude-redondance-hive.md) §2), validation (−0,5), échec (−0,3). `fit` est un estimateur de compétence (§2.6, `[0,1]`), `cost`, `risk`, `novelty` sont fournis par les candidats ; signes dans `U` : `+β·fit − α·cost − μ·risk + ξ·novelty`. Le repos est un candidat d'utilité 0 ; `P(i) = exp((Uᵢ − U_max)/T) / Σ exp(·)` avec `T = 0,3` fixe (soustraction du maximum pour la stabilité numérique ; `T > 0` requis, constant dans le code).
- **Écart avec la conception** : le document fondateur HIVE (p.10) comporte aussi un terme `−ν·redundancy` ; il est **absent du code**. Étudié dans [etude-redondance-hive.md](etude-redondance-hive.md) ; le moteur n'est pas modifié pour s'aligner sur la théorie.
- **S** : choix softmax (concept général de sélection probabiliste) ; non rattaché ici à une source consultée.
- **C** : coefficients = **choix d'ingénierie, valeurs initiales non calibrées** ; le poids `activity = −0,9` (inhibition de ce qui est déjà en cours) est une hypothèse de conception, sans effet dans le code actuel.
- **V** : simulations de l'équipe (`sim/`) et tests ; pas de calibration.

### 2.3 HIVE — signaux (stigmergie)
- **E** : décroissance exponentielle `v(t) = v₀·exp(−ln 2·Δt / T½)` ; dépôt cumulé borné à 1 ; diffusion désactivée (`d = 0`) ; plancher recalculé depuis l'état réel (`signals.mjs`).
- **P** : `T½` = 10 min (activité), 30 min (exploration), 30 min par défaut ; dépôts selon l'événement (ex. `task.refused` : erreur 0,6, échec 0,4, incertitude 0,3 ; `task.accepted` : validation 1).
- **S** : concept de stigmergie (Grassé 1959, niveau et titre complet vérifiés dans `bibliography-notes.md`) ; l'évaporation est un concept des algorithmes de colonies de fourmis ; les valeurs de demi-vie ne viennent d'aucune source.
- **C** : demi-vies et dépôts = **choix d'ingénierie** (échelles de temps de missions d'agents, pas de phéromones) ; hypothèse : ces échelles sont adaptées à des missions de minutes à quelques heures.
- **V** : aucune sensibilité mesurée.

### 2.4 HIVE — régulation de la population
- **Fonctions** : `target`, `evaluate`, `workSlots` (`strategies/hive/homeostasis.mjs`), appelées une fois par évaluation d'époque dans `strategies/hive/index.mjs`. Règle exacte : `N* = min(Nmax, budget.maxConcurrent, créneaux budgétaires, max(yeux, créneaux de travail))` avec `yeux = 2` si une tâche en relecture est critique ou demande une relecture par un pair, sinon `0` ; `créneaux budgétaires = ⌊(limite − dépensé − réservé)/estimation⌋ + appels en cours`.
- **Hystérésis** : +1 agent après 2 évaluations consécutives où `N*` dépasse le nombre d'agents éveillés ; −1 après 3 consécutives en dessous ; un seul agent par évaluation ; les compteurs repartent à 0 après un changement.
- **Exceptions à la règle générale** : (i) la mission démarre avec **un** agent (`peer-1`, généraliste), sans évaluation ; (ii) l'exigence de deux paires d'yeux est **plafonnée** par `Nmax`, par la concurrence maximale et par le budget (le `min` prime) ; (iii) à la réduction, l'agent endormi est le dernier éveillé qui n'a **ni activation en cours ni bail sur une tâche** ; s'il n'y en a pas, rien ne se passe ; (iv) à la croissance, on **réveille** d'abord un agent dormant (seuil le plus bas pour le besoin dominant : relecture > exploration > construction), sinon on **crée** un profil le plus réceptif à ce besoin ; (v) l'ordre des agents et les tirages dépendent de la graine de la mission.
- **Paramètres** : `Nmax = 8`, `GROW_AFTER = 2`, `SHRINK_AFTER = 3` ; défaut `maxConcurrent = 3` (budget).
- **Classification** : homéostasie de taille de colonie = règle d'ingénierie (idée de régulation de la population, non rattachée ici à une source consultée) ; valeurs **provisoires**.

### 2.5 HIVE — patience et suspension
- **Fonctions** : bloc `patience` de `strategies/hive/index.mjs` (calcul par époque) et boucle de `core/runtime.mjs` (cumul, décision, `mission.suspend`).
- **Équations exactes** : par époque où quelqu'un a pu agir, `q = 1 − Π(1 − pᵢ)` (les `pᵢ` = probabilités d'activation de chaque agent, `activationProbability`), coût `c = −ln(1 − min(q, 1 − 10⁻¹²))` ; budget `B = −ln(0,01) ≈ 4,605` ; suspension quand `Σc ≥ B`, ou après `maxMs = 20 min`, ou (blocage structurel, aucun agent ne pouvait agir et rien n'était dû) quand le cumul des époques consécutives atteint `B` (coût `B/3` par époque, `grace = 3`). **Risque résiduel** affiché = `exp(−Σc)` = `Π(1 − q_e)`.
- **Interprétation correcte** : sous le modèle de tirage, `exp(−Σc)` est la probabilité conditionnelle d'observer **cette succession d'époques sans activation**. Ce n'est **ni** la probabilité d'échec de la mission, **ni** la probabilité qu'un agent agisse plus tard. Le seuil de 1 % est un **seuil de décision de patience**, pas un taux d'erreur de la mission.
- **Hypothèses d'indépendance** : (a) *entre agents* à l'intérieur d'une époque (un tirage par agent, époque et classe, graines indépendantes) ; (b) *entre époques* : le produit `Π(1 − q_e)` suppose des tirages indépendants d'une époque à l'autre, alors que les `q_e` dépendent d'un état qui évolue (signaux, tâches) ; les tirages sont déterministes sous graine. Ces hypothèses sont des **hypothèses du modèle**, non vérifiées empiriquement.
- **Paramètres** : risque 0,01 ; durée maximale 20 min ; grâce structurelle 3 ; époque `EVALUATION_MS = 30 s`.
- **Classification** : la forme est de la statistique élémentaire (log-vraisemblance d'une suite de non-événements) ; les seuils sont des **choix d'ingénierie**.

### 2.6 Estimateurs de compétence (trois, à ne pas confondre)
Les observations utilisées : table `observations`, une ligne par verdict, `ok ∈ {0,1}`, retenue seulement si `counted = 1` (preuve admissible : vérification du moteur, relecture indépendante ou personne ; auto-évaluation écartée ; échec imputable à l'environnement, à une permission ou à une interruption écarté ; un seul résultat compté par révision d'une tâche — `core/observations.mjs`).

| Estimateur | Fichier / fonction | Entrées | Formule exacte | Prior (lecture bêta) | Usage |
|---|---|---|---|---|---|
| Niveau d'un agent dans un domaine | `core/competency.mjs` `level` | `n`, `s` de l'agent × domaine | `(4·q₀ + s)/(4 + n)`, `q₀ = profile.competencies[domaine] ?? 0` | Beta(4q₀, 4(1−q₀)) : poids 4, moyenne `q₀` ; ex. `q₀ = 0,6` → Beta(2,4 ; 1,6) ; **`q₀ = 0` (domaine non déclaré) → paramètre α = 0, a priori impropre** | TEAM : éligibilité (seuil strict) et score |
| Compétence agent × modèle × domaine | `core/agents.mjs` `competence` | `n`, `s` de l'agent × modèle × domaine | `(2 + s)/(4 + n)` | Beta(2, 2) : poids 4, moyenne 0,5 | HIVE : terme `fit` de l'utilité (0,5 sans tâche) |
| Qualité d'une ressource | `core/routing.mjs` `quality` | `n`, `s` de la ressource × domaine | `(4·q₀ + s)/(4 + n)`, `q₀ = resource.quality ?? 0,5` | Beta(4q₀, 4(1−q₀)) | choix de ressource (`routing.policy = adaptive`) |

- **Correction d'une confusion** : le « 4 » est le **poids total de l'a priori** (α₀ + β₀ = 4 pseudo-observations), non un numérateur ; le numérateur est `α₀ + s`. Les deux a priori de poids 4 ont des **espérances initiales différentes** (`q₀` déclaré, ou 0,5). `DEFAULT_LEVEL = 0,6` est le niveau **requis** par défaut d'une tâche sans exigence, pas un prior d'estimation.
- **Compatibilité bêta-binomiale** : l'interprétation suppose des résultats binaires indépendants et de même probabilité (échangeables). Réserves : les tâches diffèrent en difficulté ; les observations d'un même agent sont corrélées ; `counted` filtre selon la preuve (biais possible de sélection) ; `ok` est un verdict de vérification, pas un tirage d'une probabilité de succès « vraie ». L'estimateur est donc un **lissage heuristique** à pseudo-observations ; sa lecture bayésienne est une commodité, non une validation.
- **Raison de la coexistence** : non documentée dans le code ni dans les documents consultés ; `core/agents.mjs` annonce « simple Bayesian estimate » ; décision historique **inconnue**.
- **Conséquences possibles** : pour un même agent, le `fit` vu par HIVE (prior 0,5, découpé par modèle) et le niveau vu par TEAM (prior déclaré, tous modèles confondus) peuvent différer ; l'a priori impropre de `level` à `q₀ = 0` fait tendre l'estimation vers 0 tant que les observations sont peu nombreuses (`n = 0` donne 0). Les trois sont conservés (décision du 27 décembre 2026) ; grandeurs cibles, cas limites et orientations futures, non implémentées : [etude-estimateurs-et-cout.md](etude-estimateurs-et-cout.md).

### 2.7 Sélection de ressource (routage adaptatif)
- **E** : qualité lissée `(4·prior + s)/(4 + n)` sur les observations comptées (ressource × domaine) ; coût pondéré `{cost .3, latency .1, risk .5, switch .1, quota .3}` ; politique par défaut `first` ; l'enjeu `stakes` ∈ [0,5 ; 2] (`core/routing.mjs`).
- **Remarque** : le routage adaptatif est **indépendant** des états de `ADAPTIVE` (mécanisme `routing` déclaré `implemented: false`) ; ne pas les confondre.
- **C** : **choix d'ingénierie** ; inconnu traité au pire (prix, latence) ou à moitié utilisé (quota) : hypothèse prudente.

### 2.8 Budget
- **Fonctions** : `ledger`, réservation/règlement et refus (`core/resources.mjs`, `CLOSING_SHARE`, `CLOSING_ACTIONS`).
- **Règle exacte** : arrêt si `dépensé + réservé + estimation > limite` ; si `dépensé + réservé ≥ 0,85·limite`, seules les actions `verify` et `consolidate` sont admises.
- **Unité** : les **jetons pondérés** (`entrée 1, lecture de cache 0,1, écriture de cache 1, sortie 5`) sont une **unité comptable interne** de MYRMIND ; ils ne mesurent ni un coût financier ni une consommation d'un fournisseur donné, et ne sont pas comparables entre fournisseurs. Limites par défaut : 200 000 jetons pondérés, 60 activations, 3 concurrentes, 20 appels de modèle.
- **Classification** : règle d'ingénierie ; poids = ordres de grandeur relatifs choisis, non cités ; seuil 0,85 = choix de clôture.

### 2.9 Délégation — fonction de bénéfice
- **Fonction** : `benefit(view, tasks, params)` et `makespan` (`strategies/delegation/benefit.mjs`) ; résultat consigné avec ses nombres.
- **Équations exactes** (unité : le coût d'un appel de modèle) : durée d'une tâche `d = max(1, difficulté)` ; `direct = Σ d` sur les tâches prêtes ; tâches `indépendantes` = sous-ensemble compatible (écritures disjointes, `strategies/assign.mjs`) ; nombre de travailleurs `w = max(1, min(4, maxConcurrent, |indépendantes|))` ; `parallel = makespan(durées indépendantes, w) + Σ d des tâches non indépendantes`, où `makespan` répartit les durées triées par ordre décroissant sur `w` voies, toujours sur la voie la moins chargée (heuristique gloutonne **LPT**, pas l'optimum) et retourne la charge maximale ; `gain = timeValue·max(0, direct − parallel)` ; `coût = planning + setup·w`.
- **Décision** : déléguer si une tâche est critique ou demande une relecture indépendante (« on ne se relit pas soi-même ») ; ou si `delegation.direct === false` (forcé) ; sinon si `gain > coût`.
- **Paramètres** : `timeValue = 1`, `setup = 0,3`, `planning = 1` (modifiables par mission), `MAX_WORKERS = 4`. Cas limites : aucune tâche indépendante → `w = 1`, `parallel = direct`, `gain = 0` → ne délègue pas (hors exceptions) ; `gain` et `coût` arrondis à 2 décimales dans la trace seulement.
- **Hypothèses** : durée proportionnelle à la difficulté ; appels de modèle de coût unitaire ; temps d'attente évalué avec le même coefficient que le coût de planification ; indépendance des tâches = compatibilité d'écriture, non indépendance logique.
- **Classification** : estimation d'ingénierie, **non calibrée** (dit dans le code) ; l'ordonnancement LPT est une heuristique classique (non rattachée ici à une source consultée).

## 2 bis. Écarts entre la conception et l'implémentation

Un écart n'est pas un défaut par défaut. Classement : **S** simplification volontaire · **N** mécanisme non implémenté · **E** évolution du modèle · **I** incohérence potentielle · **H** décision historique inconnue.

| Écart | Classe | Preuve | Suite |
|---|---|---|---|
| Terme `−ν·redundancy` du document fondateur HIVE (p.10) absent de l'utilité | N, origine H | `utility` de `agent.mjs` n'a que `β α μ ξ` ; des filtres empêchent le double travail sur une même tâche, sans être ce terme | étudié (#92), [etude-redondance-hive.md](etude-redondance-hive.md) ; moteur non modifié |
| Diffusion des signaux désactivée (`d = 0`) | S | commentaire de `signals.mjs` | à documenter comme choix |
| Adaptation des seuils de profil désactivée | N | commentaire de `profiles.mjs` | état de la conception à relire |
| Trois estimateurs de compétence de priors différents | H / I | §2.6 | issue d'investigation (rôles, cohérence) |
| `routing` déclaré `implemented: false` dans ADAPTIVE alors que le routage adaptatif existe hors ADAPTIVE | H | `core/adaptive.mjs`, `core/routing.mjs` | clarifier le vocabulaire |

## 3. Paramètres à analyser (liste, sans lancer de campagne)

| Besoin | Paramètres concernés |
|---|---|
| Analyse de sensibilité | exposant et seuils de réceptivité ; coefficients `β α μ ξ` ; température ; demi-vies ; `Nmax`, croissance/réduction |
| Calibration | priors de compétence (4 et 2) ; poids de routage ; poids de tokens ; seuil de clôture 0,85 |
| Comparaison de formalismes | réceptivité sigmoïde `s²/(s²+θ²)` vs seuil dur vs autres exposants ; softmax vs choix déterministe ; estimateur lissé vs intervalle crédible |
| Robustesse | indépendance des tirages (patience) ; effets de bord `θ = 0` |
| Validation multi-contexte | tailles de mission, nombre et types d'agents, fournisseurs, charges variées |

Un résultat d'hypothèse invalidée est un résultat utile : ces analyses seront décidées une à une, avec accord, sur le banc.

## 4. Issues d'investigation proposées (non ouvertes)
1. Terme de redondance de l'utilité HIVE : étudié (#92), voir [etude-redondance-hive.md](etude-redondance-hive.md) ; la répétition de contenu reste à mesurer.
2. Estimateurs de compétence : étudiés (#93), voir [etude-estimateurs-et-cout.md](etude-estimateurs-et-cout.md) ; les mesures restent à faire à la caractérisation.

## 5. Limites de cet inventaire
Lecture du code, pas exécution de nouvelles mesures. Les sources scientifiques ne sont citées que pour le **concept**. Les passages exacts des publications d'inspiration (notamment Theraulaz et al. 1998) restent à lire avant toute section D3 finalisée. Les valeurs ci-dessus sont celles de `dev` à la date du document ; le code fait foi.
