# MYRMIND : spécification du socle commun (v0.2, pour validation)

Références : [modèle Hive](models/MYRMIND_HIVE_modele_stigmergique.pdf) (« H p.N ») et [modèle Team](models/MYRMIND_TEAM_modele_organisationnel.pdf) (« T p.N »), complétés par les précisions de l'auteur du 16 décembre 2026 et, pour Solo et Délégation, par les [définitions des quatre modes](conception-modes.md). Le socle sert **les quatre modes**. Point de départ : version 0.3.63. **Rien de ce qui suit n'est implémenté.** Toutes les valeurs numériques sont des réglages de départ, non calibrés.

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
3. Aucune activation sans réservation ; une fois le budget dépassé, aucune nouvelle activation (§8).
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

### 5.4 Le wiki dans les quatre modes

Le wiki est la mémoire fondamentale de MYRMIND : la même base sert les quatre modes, et changer de mode dans une conversation garde la mission et ce qu'elle a appris. L'onglet Wiki montre les portées mission, projet et globale, avec le statut de chaque assertion.

| Mode | Qui consulte | Qui écrit | Comment le moteur alimente sans compter sur la consigne |
|---|---|---|---|
| Solo | l'agent du chat, à la demande | l'agent du chat | journal des activations et fichiers modifiés ; aucune assertion déduite automatiquement |
| Délégation | l'orchestrateur, qui désigne des assertions aux sous-agents | l'orchestrateur et les rapports | chaque rapport final devient des assertions `candidate` liées à l'activation |
| Team | tous, par leur paquet de contexte | toute l'équipe | décisions, objections, rapports, résultats de revue |
| Hive | tous, par leur paquet de contexte | tout l'essaim | livraisons, verdicts, échecs |

Outils communs : `wiki_search`, `wiki_read`, `claim_assert`, `claim_challenge`, `evidence_attach`. Une assertion écrite par un modèle naît `candidate` dans tous les modes ; seules les règles du §5.2 la font monter.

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

Le modèle est choisi à chaque activation : par la politique de routage (compétence, difficulté, budget, disponibilité), jamais inscrit dans l'identité. Les abonnements Claude et Codex d'abord.

**Modèles par API et locaux : interface fixée dès maintenant, intégration plus tard.** L'adaptateur `openai-compatible` reçoit `{baseURL, model, contextWindow, maxParallel, pricing?}`, exécute lui-même la boucle d'outils (le moteur fournit leurs définitions et les exécute sous ses contrôles) et déclare `resume: false` : sa session est l'historique conservé par MYRMIND. L'adaptateur `scripted` vérifie dès la phase 3 que l'interface ne suppose rien de propre à Claude ou Codex.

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

Le contexte est mesuré en trois parts, jamais additionnées à l'aveugle :

| Mesure | Origine |
|---|---|
| contexte MYRMIND | estimé par le moteur sur le paquet qu'il assemble, avec sa composition |
| contexte fournisseur | ce que le client ajoute : entrée du premier appel d'une session neuve, moins l'estimation MYRMIND (valeur dérivée, marquée comme telle) |
| cache | `cacheRead` et `cacheWrite` tels que rapportés |

`Usage` porte en plus `myrmindContext: number|null` et `providerContext: number|null`.

Une valeur inconnue reste `null`, jamais zéro. Avec un abonnement, le coût monétaire est généralement inconnu ; le budget s'exprime en tokens pondérés (entrée 1, cache lu 0,1, sortie 5), pondération elle aussi configurable.

## 8. Ressources, concurrence, arrêt

- **Budget, limite souple :** réservation d'une estimation avant chaque activation, réconciliation après. À 85 %, seules la validation et la clôture démarrent encore ; à 100 %, plus aucune nouvelle activation. Les activations en cours finissent, et le dépassement est enregistré. L'utilisateur peut relever le budget ou annuler.
- **Baux :** 120 s, renouvelés par le runtime tant que le processus de l'agent vit ; une sortie arrivée avec un jeton périmé est conservée en trace sans être appliquée (H p.21).
- **Fichiers :** verrou par chemin ; worktree git par activation d'écriture quand le projet est un dépôt, puis intégration ; sinon écriture directe sous verrou et contrôle du périmètre après coup.
- **Fin :** `SUCCESS` (critères validés), `BLOCKED` (rien ne peut avancer), `EXHAUSTED` (budget ou échéance), `CANCELLED`.
- **Reprise :** relire les projections, expirer les baux, réconcilier les activations en vol, réévaluer l'éligibilité.

### 8.1 Permissions déclarées et restrictions imposées

Un mandat **déclare** des droits ; seul un mécanisme les **impose**. Chaque droit porte son niveau, affiché dans l'interface et enregistré avec l'activation :

| Niveau | Signification |
|---|---|
| `engine` | le moteur refuse la commande (état, tâches, wiki, messages) |
| `os` | bac à sable du système (Codex en `read-only` ou `workspace-write`) |
| `client` | liste d'outils et mode du client (Claude `--tools`, mode de permission) |
| `detected` | non empêché, contrôlé après coup (périmètre de fichiers d'un mandat) |
| `declared` | simple consigne |

```js
/** @typedef Right { action: string, scope: string, enforcement: 'engine'|'os'|'client'|'detected'|'declared' } */
```

Le niveau dépend de l'adaptateur. Le bac à sable de Codex porte sur l'espace de travail entier, pas sur le périmètre du mandat, et ne couvre pas les serveurs d'outils. Un mandat qui exige une restriction `os` ou `client` n'est pas confié à un adaptateur incapable de l'imposer.

## 9. Contrats des modes

| Module du socle | Solo | Délégation | Hive | Team |
|---|---|---|---|---|
| événements, usage, journal | oui | oui | oui | oui |
| connaissances (wiki) | oui | oui | oui | oui |
| adaptateurs et sessions | oui | oui | oui | oui |
| tâches, baux, verrous | non | oui, sans dépendances imposées | oui | oui |
| messages entre agents | non | non (rapport à l'orchestrateur) | oui | oui |
| population et recrutement | non | non | oui | oui |
| qui décide | l'utilisateur et l'agent du chat | l'orchestrateur | les agents | l'orchestrateur et les responsables |

Hive et Team sont des `Strategy`. Solo et Délégation sont des cas plus simples du même moteur, décrits en 9.3 et 9.4.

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

### 9.3 Solo

- Le chat **est** l'agent : ses outils, sa session (`stateful`), ses permissions. Aucune méthode imposée.
- Une mission par conversation, un agent, une activation par message.
- Seuls ajouts : les outils du wiki, une consigne courte sur leur usage, la mesure d'usage.
- Changement de modèle ou bascule de quota : session neuve, avec le point de reprise et l'historique.

### 9.4 Délégation

- L'orchestrateur découpe en tâches indépendantes (`task.propose`, sans dépendances entre elles) ; il fait lui-même les petites.
- Un sous-agent par tâche, `stateless`, sans messagerie ; il rend un rapport.
- Le moteur refuse deux tâches parallèles sur les mêmes fichiers, réserve le budget et écrit les rapports au wiki.
- L'orchestrateur vérifie et rassemble. Pas de revue obligatoire, sauf livrable déclaré critique.

```js
/** @typedef Report { task: string, status: 'done'|'partial'|'failed', summary: string,
 *  files: string[], checks: {command: string, result: string}[], claims: string[] } */
```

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
| `plugins/dsh-llm-claude-cli`, `dsh-steer`, `dsh-agent-status` | conservés pour Solo (API) et Délégation jusqu'à leur bascule | |
| `dsh/agent.md`, `subagents.md`, `wiki.md` | consignes à adapter aux outils du wiki | §9.3, §9.4 |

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
| 4 bis | Wiki du socle branché sur Solo et Délégation ; import des pages existantes comme notes de mission | une conversation retrouve son wiki en changeant de mode ; une assertion validée est relue dans une autre conversation | **oui** |
| 5 | Hive minimale | population 1→N, signaux, choix numérique, dans le simulateur | non |
| 6 | Team minimale | recrutement, mandats, affectation, blocage, dans le simulateur | non |
| 7 | Adaptateurs réels et sessions ; interface | une mission réelle par mode ; usage mesuré par stratégie de session | **oui** |
| 8 | Comparaisons | tâches à tests cachés, budgets égaux, répétitions | **oui** |
| 9 | Diffusion, adaptation, profils sociaux, confiance, coalitions | un mécanisme à la fois, avec ablation | oui |

Jusqu'à la phase 6, les modes actuels restent ceux que l'on utilise, avec en plus le wiki du socle pour Solo et Délégation dès la phase 4 bis. Le nouveau moteur s'active par `orchestrator.engine: "core"`. Hive puis Team basculent après la phase 8 ; l'ancien code est alors supprimé.

**Point de restauration :** le commit de la 0.3.63, non poussé.

## 13. Divergences avec les PDF et compromis

| N° | PDF | Proposition | Raison | Risque |
|---|---|---|---|---|
| 1 | Cœur TypeScript (H p.24, T p.25) | JavaScript avec types vérifiés | dépôt sans compilation ni dépendance | contrats moins stricts |
| 2 | SQLite | `node:sqlite` | aucune dépendance | module encore signalé expérimental ; demande Node 22.13+ pour le processus du runtime |
| 3 | Réservation d'un majorant sûr (H p.22, T p.26) | limite souple : plus de nouvelle activation après dépassement | les clients d'abonnement ne bornent pas un appel à l'avance | dépassement par les activations en cours |
| 4 | Permissions et périmètre par mandat | niveau d'application explicite par droit (§8.1) | pas de bac à sable propre à MYRMIND | périmètre seulement `detected` |
| 5 | Tests exécutés par le programme | seulement avec « Full access » ; sinon par un agent vérificateur | exécuter du code produit par un modèle hors bac à sable est refusé | preuve plus faible |
| 6 | Contexte de 7 000 à 8 000 tokens (H p.29, T p.22) | la cible vise la part ajoutée par MYRMIND | environ 27 000 tokens mesurés au premier appel d'un sous-agent Claude (consignes et outils du client) ; réductible à mesurer en phase 7 | coût élevé en `stateless` |
| 7 | Wiki : SQLite canonique, Markdown en vue (H p.15) | oui dans les quatre modes ; les pages Markdown existantes sont importées comme notes de mission | une seule source | Solo doit passer par les outils du wiki, ce qu'un petit modèle peut oublier |
| 8 | Deux stratégies seulement | Solo et Délégation sur le même socle, sans stratégie de population | les PDF ne les décrivent pas ; le wiki est commun | socle plus large à tester |
| 9 | Hive H p.11 : plafond 8 ; parfois 32 en simulation | 8 en réel, et `maxParallel` du fournisseur | modèles gratuits : environ 5 requêtes | — |
| 10 | Diffusion, adaptation, génome social, coalitions | interfaces présentes, désactivées | calibrer le modèle minimal d'abord (H p.29) | — |
| 11 | Modèles par API et locaux | interface fixée maintenant, intégration après la phase 8 | leur boucle d'outils vit aujourd'hui dans dsh | pas d'essaim gratuit avant |

## 14. Décisions de l'auteur (16 décembre 2026)

| Point | Décision |
|---|---|
| Budget des abonnements | limite souple, arrêt des nouvelles activations après dépassement |
| Permissions | distinguer le déclaré de ce qu'un bac à sable impose |
| Contexte | mesurer séparément MYRMIND, fournisseur et cache |
| Modèles locaux | interfaces dès maintenant, intégration plus tard |
| Choix dans Hive | algorithmique et individuel, avec option de décision par LLM |
| Périmètre du socle | les quatre modes |
| Point de restauration | commit de la 0.3.63, sans push |

**Restent à confirmer :** JavaScript typé plutôt que TypeScript (divergence 1), `node:sqlite` (divergence 2), et la promotion vers la mémoire globale uniquement sur accord explicite.
