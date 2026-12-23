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
- **E** : `r = s² / (s² + θ²)`, avec `s` = max des stimulus de la classe (urgence, opportunité, exploration, incertitude, erreur, maintenance), `θ` = seuil de la classe du profil (`strategies/hive/agent.mjs`).
- **P** : exposant `2` (`EXPONENT`) ; seuils de 0,2 à 0,75 par classe et par profil (`generalist` 0,5 partout ; `explorer`, `builder`, `verifier`, `archivist` : 0,2 sur leur classe propre, 0,45–0,75 ailleurs). Domaine : `s, θ ≥ 0` ; `r ∈ [0,1)` ; `r = 0,5` quand `s = θ`. Cas limite : `s = θ = 0` donne `0/0` (non défini) ; le code ne le traite pas explicitement — à vérifier si un seuil nul est possible.
- **S** : le document fondateur HIVE (p.10) attribue la forme à un modèle de seuil de réponse inspiré de Theraulaz, Bonabeau & Deneubourg (1998) [niveau de consultation de la publication : voir `references.bib`, à relire ; **le passage exact n'a pas été vérifié**]. La formule n'est donc pas attribuée à la publication ici.
- **C** : concept = modèle de seuil de réponse (bio-inspiré) ; exposant 2 = choix de forme (sigmoïde) à justifier ; valeurs des seuils = **valeurs provisoires**.
- **V** : tests unitaires de la forme ; aucune calibration sur des données.

### 2.2 HIVE — utilité et choix de l'action
- **E** : `U = Σ w_k·signal_k + β·fit − α·cost − μ·risk + ξ·novelty` ; tirage softmax sur les candidats ouverts **et le repos** (utilité 0), température `profile.temperature` (`agent.mjs`).
- **P** : `β = 0,5`, `α = 0,4`, `μ = 0,2`, `ξ = 0,1` ; poids de signaux `{urgency .4, opportunity .6, exploration .3, uncertainty .4, error .7, activity −.9, validation −.5, failure −.3, maintenance .3}` ; température `0,3`.
- **Écart avec la conception** : le document fondateur HIVE (p.10) comporte aussi un terme `−ν·redundancy` ; il est **absent du code**. Écart à documenter ou à traiter dans une issue séparée ; le moteur n'est pas modifié pour s'aligner sur la théorie.
- **S** : choix softmax (concept général de sélection probabiliste) ; non rattaché ici à une source consultée.
- **C** : coefficients = **choix d'ingénierie, valeurs initiales non calibrées** ; le poids `activity = −0,9` (inhibition de ce qui est déjà en cours) est une hypothèse de conception.
- **V** : simulations de l'équipe (`sim/`) et tests ; pas de calibration.

### 2.3 HIVE — signaux (stigmergie)
- **E** : décroissance exponentielle `v(t) = v₀·exp(−ln 2·Δt / T½)` ; dépôt cumulé borné à 1 ; diffusion désactivée (`d = 0`) ; plancher recalculé depuis l'état réel (`signals.mjs`).
- **P** : `T½` = 10 min (activité), 30 min (exploration), 30 min par défaut ; dépôts selon l'événement (ex. `task.refused` : erreur 0,6, échec 0,4, incertitude 0,3 ; `task.accepted` : validation 1).
- **S** : concept de stigmergie (Grassé 1959, niveau et titre complet vérifiés dans `bibliography-notes.md`) ; l'évaporation est un concept des algorithmes de colonies de fourmis ; les valeurs de demi-vie ne viennent d'aucune source.
- **C** : demi-vies et dépôts = **choix d'ingénierie** (échelles de temps de missions d'agents, pas de phéromones) ; hypothèse : ces échelles sont adaptées à des missions de minutes à quelques heures.
- **V** : aucune sensibilité mesurée.

### 2.4 HIVE — régulation de la population
- **E** : `N* = min(Nmax, créneaux budgétaires, créneaux de travail)`, deux si une livraison critique attend une seconde lecture ; hystérésis : +1 après 2 évaluations au-dessus, −1 après 3 au-dessous (`homeostasis.mjs`).
- **P** : `Nmax = 8`, croissance 2, réduction 3.
- **C** : règle d'ingénierie (homéostasie de la taille de colonie) ; valeurs = **provisoires**.

### 2.5 HIVE — patience et suspension
- **E** : coût d'une époque sans action `−ln(1 − q)` (`q` = probabilité qu'au moins un agent agisse, tirages indépendants) ; budget `−ln(risque)` ; **risque résiduel** `exp(−Σ coûts)` = probabilité conditionnelle, sous le modèle de tirage, d'observer cette succession d'époques sans activation (ce n'est ni la probabilité qu'un agent agisse plus tard ni celle que la mission réussisse) (`strategies/hive/index.mjs`, `core/runtime.mjs`).
- **P** : risque `0,01` (budget ≈ 4,6), durée maximale 20 min, grâce structurelle 3 ; époque de 30 s.
- **C** : la forme (log de vraisemblance) est de la **statistique élémentaire** sous l'hypothèse d'indépendance des tirages ; l'indépendance est une **hypothèse** du modèle ; les seuils sont des **choix d'ingénierie**.

### 2.6 Compétences, mandats (TEAM)
- **E** : `score = 0,6·fit + 0,2·expérience − 0,15·charge − 0,3·risque` ; `fit` = moyenne de `min(1, niveau/requis)` ; expérience = `min(1, n/5)` ; charge = `min(1, tâches ouvertes/3)` ; risque = `(1 − fit)·(critique ? 1 : 0,5)` (`core/competency.mjs`). Niveau estimé : `(prior·4 + succès)/(4 + n)` avec niveau par défaut `0,6` ; `core/agents.mjs` : `(2 + s)/(4 + n)`.
- **S** : mémoire transactive (Wegner) et contract net (Smith) inspirent la répartition ; le document fondateur précise que le contract net inspire des mandats, sans protocole de négociation adopté. Les formules n'en proviennent pas.
- **C** : poids = **choix d'ingénierie** ; l'estimateur lissé à pseudo-observations est une forme **bayésienne simple** (prior Beta implicite) dont le poids du prior (4 ou 2 pseudo-observations) est un **paramètre non calibré** ; **deux estimateurs coexistent** avec des priors différents (à clarifier).

### 2.7 Sélection de ressource (routage adaptatif)
- **E** : qualité lissée `(4·prior + s)/(4 + n)` sur les observations comptées (ressource × domaine) ; coût pondéré `{cost .3, latency .1, risk .5, switch .1, quota .3}` ; politique par défaut `first` ; l'enjeu `stakes` ∈ [0,5 ; 2] (`core/routing.mjs`).
- **Remarque** : le routage adaptatif est **indépendant** des états de `ADAPTIVE` (mécanisme `routing` déclaré `implemented: false`) ; ne pas les confondre.
- **C** : **choix d'ingénierie** ; inconnu traité au pire (prix, latence) ou à moitié utilisé (quota) : hypothèse prudente.

### 2.8 Budget
- **E** : réservation puis règlement ; arrêt si `dépensé + réservé + estimation > limite` ; au-delà de `0,85·limite` seules `verify` et `consolidate` sont admises (`core/resources.mjs`).
- **P** : poids de jetons `{entrée 1, lecture cache 0,1, écriture cache 1, sortie 5}` ; limites par défaut 200 000 jetons pondérés, 60 activations, 3 concurrentes, 20 appels de modèle.
- **C** : **règle d'ingénierie** ; les poids reflètent des tarifs relatifs approximatifs de fournisseurs (non une source citée) ; le seuil `0,85` est un choix de clôture.

### 2.9 Délégation
- **E** : bénéfice estimé en unités d'appels de modèle (`strategies/delegation/benefit.mjs`) ; `MAX_WORKERS = 4`, `{timeValue 1, setup 0,3, planning 1}`.
- **C** : **hypothèse non calibrée** (le code le dit) ; inspiration : décomposition de tâches et allocation (à documenter après lecture des sources de niveau F/A).

## 3. Paramètres à analyser (liste, sans lancer de campagne)

| Besoin | Paramètres concernés |
|---|---|
| Analyse de sensibilité | exposant et seuils de réceptivité ; coefficients `β α μ ξ` ; température ; demi-vies ; `Nmax`, croissance/réduction |
| Calibration | priors de compétence (4 et 2) ; poids de routage ; poids de tokens ; seuil de clôture 0,85 |
| Comparaison de formalismes | réceptivité sigmoïde `s²/(s²+θ²)` vs seuil dur vs autres exposants ; softmax vs choix déterministe ; estimateur lissé vs intervalle crédible |
| Robustesse | indépendance des tirages (patience) ; effets de bord `θ = 0` |
| Validation multi-contexte | tailles de mission, nombre et types d'agents, fournisseurs, charges variées |

Un résultat d'hypothèse invalidée est un résultat utile : ces analyses seront décidées une à une, avec accord, sur le banc.

## 4. Limites de cet inventaire
Lecture du code, pas exécution de nouvelles mesures. Les sources scientifiques ne sont citées que pour le **concept**. Les passages exacts des publications d'inspiration (notamment Theraulaz et al. 1998) restent à lire avant toute section D3 finalisée. Les valeurs ci-dessus sont celles de `dev` à la date du document ; le code fait foi.
