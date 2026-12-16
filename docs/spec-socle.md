# MYRMIND : spécification du socle commun (v0.1, pour validation)

Références : [modèle Hive](models/MYRMIND_HIVE_modele_stigmergique.pdf) (« H p.N ») et [modèle Team](models/MYRMIND_TEAM_modele_organisationnel.pdf) (« T p.N »), complétés par les précisions de l'auteur du 16 décembre 2026. Point de départ : version 0.3.63. **Rien de ce qui suit n'est implémenté.** Toutes les valeurs numériques sont des réglages de départ, non calibrés.

---

## 1. Principes

1. **Le moteur est déterministe et n'appelle aucun LLM.** Il tient l'état, valide les commandes, réserve les ressources, déclenche les activations.
2. **Les décisions cognitives ne le sont pas.** Un agent ou l'orchestrateur Team peut consulter un LLM. Sa réponse est une *intention* : le moteur l'accepte ou la refuse, et la journalise. Le rejeu relit les sorties enregistrées et ne rappelle aucun modèle (H p.5, T p.5).
3. **Un agent n'est ni un modèle, ni un processus, ni une session.**
4. **Tout contenu produit par un modèle est une donnée non fiable.** Aucun message ni page de wiki ne change une permission (H p.25, T p.23).
5. **Chaque mécanisme se désactive séparément** et ses paramètres sont enregistrés avec l'exécution.

## 2. Architecture

```
 Chat (extension VS Code) ── objectif, commentaires, pause, budget ──┐
                                                                     ▼
                              Runtime (un processus Node par projet)
        ┌───────────────┬─────────────┬────────────┬──────────────┐
        │ événements    │ tâches,     │ ressources │ connaissance │
        │ + projections │ baux, verrous│ + budget  │ + messages   │
        └───────────────┴──────┬──────┴────────────┴──────────────┘
                 Stratégie : hive | team   (même interface, §9)
                               │ activations
                 Adaptateurs cognitifs : scripted | claude-cli | codex-cli | api
                               │ un agent actif
                         Outils MCP → commandes vers le moteur
```

- **Persistance :** SQLite en mode WAL (`node:sqlite`, sans dépendance), une base par projet `.myrmind/myrmind.db`, une base globale `~/.myrmind/global.db`. Les vues Markdown sont régénérables.
- **Écriture :** toute modification est une transaction `commande → contrôles → événements → projections`. Le runtime et les serveurs d'outils des agents passent par le même module ; aucun n'écrit une table directement.
- **Langage :** JavaScript ESM avec types JSDoc, vérifiés en CI par `tsc --checkJs`. Pas d'étape de compilation.

```
core/
  events.mjs     journal, idempotence, rejeu
  state.mjs      schéma, projections, invariants
  tasks.mjs      machine d'état, dépendances, baux, fencing
  resources.mjs  budget, quotas, concurrence
  knowledge.mjs  assertions, preuves, portées, recherche
  social.mjs     messages, fils, boîte de réception
  agents.mjs     identité, profil, compétences, mandats, activations
  context.mjs    paquet de contexte sous budget
  runtime.mjs    boucle d'événements, population, arrêt, reprise
  tools.mjs      serveur MCP des agents
adapters/        scripted, claude-cli, codex-cli, (api)
strategies/      hive/, team/
sim/             scénarios, agents fictifs, métriques
```

## 3. Modèle d'état

### 3.1 Événements

```js
/** @typedef Event {
 *  id: string, seq: number, at: number, run: string, type: string,
 *  author: string,            // agent, 'engine' ou 'user'
 *  causedBy?: string, correlation?: string,
 *  version: number,           // version de l'état visé
 *  payload: object } */
```

Le journal est en ajout seul. Une commande porte un identifiant : la rejouer ne produit rien de plus.

### 3.2 Tables

| Table | Contenu |
|---|---|
| `events` | journal |
| `goals` | objectif, critères, contraintes, version (non modifiables par un agent) |
| `tasks`, `deps` | tâche, état, révision, périmètre de fichiers, critères, niveau, tentative |
| `leases` | ressource, détenteur, jeton croissant, expiration |
| `agents`, `profiles`, `competencies`, `mandates` | §4 |
| `sessions`, `activations` | §4, §7 |
| `signals` | nœud, canal, valeur, date |
| `messages`, `threads` | §6 |
| `claims`, `evidence`, `relations` | §5 |
| `ledger`, `usage` | réservations, dépenses mesurées |
| `runs` | stratégie, paramètres, graine, versions des modèles et consignes |

### 3.3 Tâches

`proposed → blocked | ready → leased → running ⇄ waiting → review → done`
Autres sorties : `failed`, `cancelled`, `escalated`. Un refus en revue ouvre une nouvelle **révision** de la même tâche (T p.11) ; une tâche `done` peut être rouverte si sa preuve tombe (H p.6).

### 3.4 Invariants testés

1. Une tâche a au plus un responsable par révision.
2. Aucun commit sans bail valide, jeton courant, version attendue et mandat couvrant le périmètre.
3. Aucun appel sans réservation ; `dépensé + réservé` n'est dépassé que par un écart enregistré.
4. Aucune tâche `done` sans preuve requise ; la revue d'un livrable critique vient d'un autre agent.
5. Aucune connaissance `validated` sans provenance.
6. La fin exige des critères validés, jamais un simple silence.

## 4. Agents et cycle de vie

| Élément | Durée de vie | Contenu |
|---|---|---|
| Identité | projet | identifiant, nom |
| Profil comportemental | projet, versionné | seuils, poids, température, priorités, traits |
| Compétences et expérience | projet ou globale | domaine → succès, échecs vérifiés, preuves, modèle utilisé |
| Mandat | mission, versionné | objectif local, périmètre, droits, interdits, budget, rattachement |
| État opérationnel | mission | `dormant, available, waiting, active, archived` |
| Session cognitive | variable | poignée chez le fournisseur, taille de contexte, point de reprise |
| Activation | une action | entrée, sortie, usage, durée, issue |

Une activation finie laisse l'agent `available` ou `dormant`. Un agent dormant ne coûte aucun appel.

Compétence estimée : `q = (a0 + s) / (a0 + b0 + s + f)`, `a0 = b0 = 2`, par domaine et par couple agent–modèle (T p.7).

## 5. Mémoire collective

### 5.1 Portées

| Portée | Lieu | Contenu | Passage vers la portée au-dessus |
|---|---|---|---|
| agent | base projet | expérience, essais, notes propres | jamais automatique |
| mission (conversation) | base projet | observations, hypothèses, journal | à la validation |
| projet | base projet | connaissances et méthodes validées, échecs | sur autorisation de l'utilisateur |
| globale | base globale | méthodes généralisables | — |

La recherche lit mission, puis projet, puis globale. Une promotion crée une nouvelle assertion qui référence l'originale, et retire chemins, noms et données propres au projet avant l'accord.

### 5.2 Assertion

```js
/** @typedef Claim {
 *  id: string, version: number, scope: 'agent'|'mission'|'project'|'global',
 *  kind: 'fact'|'method'|'decision'|'experiment'|'failure'|'hypothesis',
 *  text: string,
 *  status: 'candidate'|'supported'|'validated'|'disputed'|'rejected'|'stale',
 *  conditions: object,        // langage, versions, jeu de données, commit
 *  provenance: {agent: string, activation: string, at: number},
 *  evidence: string[],        // tests, fichiers par empreinte, sources
 *  relations: {type: 'supports'|'contradicts'|'supersedes'|'derived_from'|'related_to', to: string}[],
 *  reviewAfter?: number } */
```

Règles : `validated` demande un test ou un contrôle d'un autre agent ; l'accord de plusieurs agents n'est pas une preuve ; une contradiction met les deux assertions en `disputed` et crée un besoin de vérification ; un fichier cité qui change rend l'assertion `stale` ; les échecs et les rejets sont conservés avec leurs conditions.

### 5.3 Paquet de contexte

Assemblé par le moteur, dans cet ordre : règles et permissions, mandat et critères, état de la tâche et dépendances, messages adressés à l'agent, assertions pertinentes (recherche FTS, puis voisins d'un saut), références de preuve. Cible : 8 000 tokens **ajoutés par MYRMIND** (§13, divergence 6). Les éléments obligatoires ne sont jamais tronqués : au-delà, l'action est découpée. Les identifiants lus sont journalisés.

## 6. Communication (présente dès la première version)

```js
/** @typedef Message {
 *  id: string, thread: string, from: string,
 *  to: {agent?: string, capability?: string, orchestrator?: true, user?: true},
 *  intent: 'INFORM'|'ASK'|'REQUEST'|'WARN'|'PROPOSE'|'CHALLENGE'|'REFUTE'|'CONCLUDE',
 *  content: string,           // 600 caractères ; le reste par référence
 *  evidence: string[], replyExpected: boolean, ttlMs: number, task?: string } */
```

- **Messages directs**, **demandes d'aide** (`REQUEST` avec ce qui a été tenté et les preuves), **blocages** (`WARN` : la tâche passe en `waiting`, le créneau est libéré) et **discussions élémentaires** (fil, 3 participants, 6 contributions, puis résolu, non résolu ou remonté).
- **Chargement :** un agent reçoit seulement les messages qui lui sont adressés et non lus (5 au plus) et le résumé des fils de ses tâches. Jamais l'historique entier.
- Une question avec réponse attendue crée un besoin ; son expiration en crée un de replanification.
- Le moteur route sans LLM. Un message ne réveille un agent que s'il est bloquant ou adressé à lui avec réponse attendue.

## 7. Cognition, sessions et mesure

### 7.1 Adaptateur

```js
/** @typedef Adapter {
 *  id: string,
 *  capabilities(): {resume: boolean, tools: boolean, reports: string[], maxParallel: number},
 *  run(req: {model: string, effort: string, system: string, prompt: string, tools: string[],
 *            cwd: string, permissions: object, session?: Handle, deadlineMs: number,
 *            onEvent(e): void}): Promise<{status: 'ok'|'error'|'limit'|'timeout', text: string,
 *            session?: Handle, usage: Usage}>,
 *  cancel(activation: string): void } */
```

Le modèle est choisi à chaque activation : par la politique de routage (compétence, difficulté, budget, disponibilité), jamais inscrit dans l'identité. Les abonnements Claude et Codex d'abord ; `api` suit la même interface.

### 7.2 Stratégies de session

| Stratégie | Comportement | Quand |
|---|---|---|
| `stateless` | session neuve à chaque activation | témoin, revue indépendante |
| `stateful` | reprend la session de l'agent | tâche longue, mandat stable |
| `hybrid` (défaut) | reprend si même mandat, même modèle, contexte < 60 000 tokens et dernière activation récente ; sinon point de reprise puis session neuve | cas courant |

Une session ne sert qu'une activation à la fois. Changer de modèle ouvre une session neuve à partir du point de reprise.

### 7.3 Usage

```js
/** @typedef Usage {
 *  input: number|null, cacheRead: number|null, cacheWrite: number|null,
 *  output: number|null, reasoning: number|null, durationMs: number, costEur: number|null,
 *  source: 'provider'|'estimate' } */
```

Une valeur inconnue reste `null`, jamais zéro. Avec un abonnement, le coût monétaire est généralement inconnu ; le budget s'exprime en tokens pondérés (entrée 1, cache lu 0,1, sortie 5), pondération elle aussi configurable.

## 8. Ressources, concurrence, arrêt

- **Budget :** réservation d'un majorant estimé avant chaque activation, réconciliation après. 15 % réservés à la validation finale.
- **Baux :** 120 s, renouvelés par le runtime tant que le processus de l'agent vit ; une sortie arrivée avec un jeton périmé est conservée en trace sans être appliquée (H p.21).
- **Fichiers :** verrou par chemin ; worktree git par activation d'écriture quand le projet est un dépôt, puis intégration ; sinon écriture directe sous verrou et contrôle du périmètre après coup.
- **Fin :** `SUCCESS` (critères validés), `BLOCKED` (rien ne peut avancer), `EXHAUSTED` (budget ou échéance), `CANCELLED`.
- **Reprise :** relire les projections, expirer les baux, réconcilier les activations en vol, réévaluer l'éligibilité.

## 9. Contrats des stratégies

```js
/** @typedef Strategy {
 *  id: 'hive'|'team',
 *  init(goal: Goal, view: View): Command[],
 *  onEvent(event: Event, view: View): Command[],
 *  plan(view: View, capacity: number): ActivationRequest[],   // qui agit, sur quoi
 *  tools(agent: Agent): ToolName[],
 *  terminal(view: View): null|'SUCCESS'|'BLOCKED'|'EXHAUSTED' } */

/** @typedef ActivationRequest {
 *  agent: string, action: 'explore'|'produce'|'verify'|'repair'|'consolidate'|'reply'|'discuss'|'organize',
 *  task?: string, thread?: string, needs: {competencies: object, difficulty: number}, reason: string } */
```

`view` est une lecture seule. Les stratégies ne modifient rien : elles renvoient des commandes que le moteur contrôle.

**Commandes communes :** `task.propose`, `task.deliver`, `task.verdict`, `task.block`, `help.request`, `message.send`, `claim.assert`, `claim.challenge`, `evidence.attach`.

### 9.1 Hive

Trois rôles séparés dans le code, pour que le moteur ne choisisse pas à la place des agents :

| Composant | Décide | Ne décide pas |
|---|---|---|
| Homéostasie (moteur) | combien d'agents actifs, quotas, baux, arrêt | qui fait quoi |
| Politique de l'agent (profil) | quelle action il entreprend parmi les éligibles | les droits, le budget |
| Cognition (LLM) | comment il la réalise, quels besoins et messages il produit | l'état du système |

- **Amorçage** (H p.6) : le chat enregistre objectif et critères ; le moteur crée une tâche initiale et active **un** agent. Il n'y a pas de reine. Quand plus rien n'est ouvert, le moteur crée une tâche de validation finale de l'objectif.
- **Signaux** (H p.7) : `urgency, opportunity, exploration, uncertainty, error, activity, validation, failure, maintenance`, entre 0 et 1. Dépôts par règles sur les événements ; évaporation `p·e^(−λΔt)` ; plancher recalculé sur l'état réel (`P = max(p, b)`). Diffusion : désactivée au départ (`d = 0`).
- **Choix** (H p.10) : réceptivité `S²/(S²+θ²)`, puis utilité `Σ w·P + β·fit − α·cost − μ·risk − ν·redundancy + ξ·novelty`, puis softmax (`T = 0,3`, graine journalisée) ; le repos est un candidat. Option `choice: 'cognitive'` : le LLM tranche parmi les trois premiers. Le défaut est numérique.
- **Population** (H p.11) : départ 1, plafond 8, `N* = min(Nmax, Bslots, Wslots, ceil(L/C))`, hausse après deux évaluations, baisse après trois.
- **Seuils adaptatifs :** interface présente, désactivée.

### 9.2 Team

- L'**orchestrateur** est un agent doté d'un LLM, réveillé sur les événements organisationnels seulement : objectif, besoin non couvert, blocage, conflit remonté, échec répété, clôture.
- **Commandes propres :** `post.create`, `agent.recruit`, `mandate.set`, `task.assign`, `agent.strengthen` (modèle ou outils), `task.transfer`, `team.reorganize`, `decision.record`, `goal.close`.
- **Postes à la volée** (T p.6) : poste, rôles, compétences requises, droits, interdits (dont approuver son propre livrable critique), rattachement, priorités.
- **Recouvrement et divergence** (T p.8-9) : chaque agent a un vecteur de compétences et des pondérations de critères (exactitude, performance, maintenabilité, robustesse, délais, reproductibilité). Elles entrent dans sa consigne et dans les décisions (`options, critères, preuves, choix, dissentiment`).
- **Affectation** (T p.12) : filtre des éligibles par le moteur, score `F = a·M + b·E − c·L − d·C − e·R` présenté à l'orchestrateur, qui décide ; le moteur refuse un choix non éligible.
- **Départ minimal :** orchestrateur seul ; 1 à 4 exécutants actifs ; recrutement sur tâche prête sans agent éligible, après réaffectation et renforcement envisagés.

## 10. Simulateur et expérimentation

- Adaptateur `scripted` : agents fictifs dont le succès suit `logistic(a + b·compétence − c·difficulté + d·connaissance)` (H p.26), horloge logique, graines.
- Il exécute le **même moteur** que le réel.
- Comparateurs à terme : agent unique, Team fixe, Team dynamique avec et sans débat, Hive avec et sans messages, avec et sans wiki (H p.27, T p.28), à tâches, outils et budget identiques.
- Sorties par exécution : succès, coût par succès, durée, population, messages, reprises, contradictions.
- Drapeaux : `signals.evaporation, signals.diffusion, adaptation, messaging, wiki, review.independent, sessions.strategy, population.elastic, team.debate`.

## 11. Cartographie de l'existant

| Composant (0.3.63) | Sort | Vers |
|---|---|---|
| `vscode/solo.js` : lancement de Claude et Codex, lecture du flux, reprise de session | **extraire** | `adapters/claude-cli`, `codex-cli` (stratégie `stateful`) ; Solo les réutilise |
| `lib/quota.js`, `forum/limits.mjs` | réutiliser | `resources` |
| `lib/config.js` : modèles, niveaux, permissions, replis | réutiliser | routage |
| `lib/detect.js`, `keys.js`, `clients.js`, `health.js`, `models.js` | réutiliser tels quels | |
| `forum/usage.mjs`, `plugins/dsh-agent-status/meter.js` | adapter à `Usage` | |
| `forum/lock.mjs` | remplacé par les transactions | |
| `forum/hive.mjs` (besoins, castes, menu, évaporation) | **remplacé** ; reprendre : contrôle par entrées hostiles, `cannot_run`, commentaires humains, pages de wiki | `strategies/hive`, `core/tasks` |
| `forum/server.mjs` (équipes, forum, tickets, rapports) | **remplacé** pour Team ; reprendre : détection des membres silencieux, limites de débat, écriture du wiki par le programme | `strategies/team`, `social` |
| `forum/roles.json` | gabarits de postes | `strategies/team` |
| `vscode/session.js`, `extension.js`, `media/` | adapter : vues tâches, signaux, agents, messages, connaissances | |
| `vscode/wikiexport.js` | réutiliser | |
| `plugins/dsh-llm-claude-cli`, `dsh-steer`, `dsh-agent-status` | inchangés pour Solo et Délégation | |

**À récupérer dans git** (commit `16c33d1`) :

- `forum/colony.mjs` : lancement d'un agent court par tâche (Claude ou Codex, outils restreints, usage lu en fin) et son test `scripts/ci/test-colony.mjs`. C'est la base des adaptateurs.
- l'ancien `forum/hive.mjs` : discussions bornées (`ask`, `reply`, `agree`), demandes d'aide, leçons.
- `forum/traits.mjs` : pour les profils sociaux, plus tard.

## 12. Plan de migration

| Phase | Contenu | Terminée quand | Modèles réels |
|---|---|---|---|
| 0 | Commiter la 0.3.63 (sur accord) | dépôt propre | non |
| 1 | Audit détaillé, extraction des adaptateurs sans changer Solo | tests existants verts | non |
| 2 | Socle : événements, tâches, baux, budget, rejeu | invariants 1 à 4 et 6 testés, rejeu identique | non |
| 3 | Simulateur et agents fictifs | scénarios reproductibles par graine, pannes injectées | non |
| 4 | Connaissances et communication élémentaire | portées, statuts, boîte de réception, invariant 5 | non |
| 5 | Hive minimale | population 1→N, signaux, choix numérique, dans le simulateur | non |
| 6 | Team minimale | recrutement, mandats, affectation, blocage, dans le simulateur | non |
| 7 | Adaptateurs réels et sessions ; interface | une mission réelle par mode ; usage mesuré par stratégie de session | **oui** |
| 8 | Comparaisons | tâches à tests cachés, budgets égaux, répétitions | **oui** |
| 9 | Diffusion, adaptation, profils sociaux, confiance, coalitions | un mécanisme à la fois, avec ablation | oui |

Pendant les phases 1 à 6, les modes actuels restent ceux que l'on utilise. Le nouveau moteur s'active par `orchestrator.engine: "core"`. Hive puis Team basculent après la phase 8 ; l'ancien code est alors supprimé. Solo et Délégation ne changent pas, hormis l'accès au wiki de projet.

## 13. Divergences avec les PDF et compromis

| N° | PDF | Proposition | Raison | Risque |
|---|---|---|---|---|
| 1 | Cœur TypeScript (H p.24, T p.25) | JavaScript avec types vérifiés | dépôt sans compilation ni dépendance | contrats moins stricts |
| 2 | SQLite | `node:sqlite` | aucune dépendance | module encore signalé expérimental ; demande Node 22.13+ pour le processus du runtime |
| 3 | Réservation d'un majorant sûr (H p.22, T p.26) | majorant estimé, dépassement enregistré | les clients d'abonnement ne bornent pas un appel à l'avance | budget non garanti |
| 4 | Permissions et périmètre par mandat | outils et mode du client, verrous, contrôle du diff | pas de bac à sable propre à MYRMIND | un agent peut écrire hors périmètre ; détecté après coup |
| 5 | Tests exécutés par le programme | seulement avec « Full access » ; sinon par un agent vérificateur | exécuter du code produit par un modèle hors bac à sable est refusé | preuve plus faible |
| 6 | Contexte de 7 000 à 8 000 tokens (H p.29, T p.22) | la cible vise la part ajoutée par MYRMIND | environ 27 000 tokens mesurés au premier appel d'un sous-agent Claude (consignes et outils du client) ; réductible à mesurer en phase 7 | coût élevé en `stateless` |
| 7 | Wiki : SQLite canonique, Markdown en vue (H p.15) | oui pour Hive et Team ; les pages libres de Solo restent des notes de mission | Solo écrit ses pages lui-même | deux formes de notes ; rien n'est `validated` sans passer par une assertion |
| 8 | Agents propres au moteur | Solo et Délégation gardent le mécanisme actuel | hors du champ des deux modèles | deux chemins d'exécution |
| 9 | Hive H p.11 : plafond 8 ; parfois 32 en simulation | 8 en réel, et `maxParallel` du fournisseur | modèles gratuits : environ 5 requêtes | — |
| 10 | Diffusion, adaptation, génome social, coalitions | interfaces présentes, désactivées | calibrer le modèle minimal d'abord (H p.29) | — |
| 11 | Modèles par API dès que possible | après la phase 8 | leur boucle d'outils vit aujourd'hui dans dsh | pas d'essaim gratuit avant |

## 14. À confirmer

1. **Choix dans Hive :** numérique par défaut (profil, seuils, tirage), le LLM n'intervenant que pour réaliser l'action. Vos deux demandes (« les agents doivent pouvoir sélectionner leurs interventions », pas le moteur) sont alors tenues par la politique de l'agent, qui est du code.
2. **Promotion vers la mémoire globale :** toujours sur votre accord explicite.
3. **Langage et stockage :** divergences 1 et 2.
