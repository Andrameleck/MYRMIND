# MYRMIND : spécification du socle commun (v1.1)

**[CORE](models/MYRMIND_CORE_vision_et_efficience_cognitive.pdf) définit la finalité de MYRMIND : l'efficience globale. Les quatre documents organisationnels décrivent les stratégies pour l'atteindre.**

Références : [Solo](models/MYRMIND_SOLO_modele_individuel.pdf) (« S p.N »), [Délégation](models/MYRMIND_DELEGATION_modele_delegation.pdf) (« D p.N »), [Hive](models/MYRMIND_HIVE_modele_stigmergique.pdf) (« H p.N »), [Team](models/MYRMIND_TEAM_modele_organisationnel.pdf) (« T p.N »), [CORE](models/MYRMIND_CORE_vision_et_efficience_cognitive.pdf) (« C p.N », document fondateur transversal, voir §16), et les précisions de l'auteur du 16 décembre 2026. Les identifiants techniques des modes sont conservés : `agent` (Solo), `subagents` (Délégation), `squad` (Team), `hive` (Hive).

Point de départ : version 0.3.63 (commit `95383a9`). Les phases 2 et 3 (§12) sont les premières à être implémentées, à côté du code actuel, qui ne change pas. Toutes les valeurs numériques sont des réglages de départ, non calibrés.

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
                 Stratégie : agent | subagents | squad | hive   (§9)
                               │ activations
                 Adaptateurs cognitifs : scripted | claude-cli | codex-cli | api
                               │ un agent actif
                         Outils MCP → commandes vers le moteur
```

- **Persistance :** SQLite en mode WAL (`node:sqlite`, sans dépendance), une base par projet `.myrmind/myrmind.db`, une base globale `~/.myrmind/global.db`. Les vues Markdown sont régénérables.
- **Écriture :** toute modification est une transaction `commande → contrôles → événements → projections`. Le runtime et les serveurs d'outils des agents passent par le même module ; aucun n'écrit une table directement.
- **Langage :** JavaScript ESM avec types JSDoc, vérifiés en CI par `tsc --checkJs` (outillage dans `tools/typecheck/`, hors du paquet livré). Pas d'étape de compilation.
- **Prérequis du nouveau moteur :** Node.js 22.13 ou plus (`node:sqlite` sans option). Il affiche encore un avertissement « experimental ». L'extension et les modes actuels restent à Node 20 ; le moteur refuse de démarrer avec un message explicite sur une version plus ancienne. L'hôte d'extensions de VS Code n'est pas concerné : le runtime est un processus `node` à part.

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
strategies/      solo/, delegation/, team/, hive/
sim/             scénarios, agents fictifs, métriques
```

## 3. Modèle d'état

### 3.1 Événements

```js
/** @typedef Event {
 *  id: string, seq: number, at: number, run: string, type: string,
 *  mission: string, mode: 'agent'|'subagents'|'squad'|'hive',
 *  schemaVersion: number, idempotencyKey: string,
 *  author: string,            // agent, 'engine' ou 'user'
 *  causedBy?: string, correlation?: string,
 *  version: number,           // version de l'état visé
 *  payload: object } */
```

Le journal est en ajout seul. Une commande porte un identifiant : la rejouer ne produit rien de plus. Les effets externes (lancer ou annuler un modèle) passent par une file persistante : après un crash entre l'appel et son enregistrement, l'activation est `unknown` et ses effets sont vérifiés (empreintes des fichiers, état du fournisseur) avant toute relance (S p.20, D p.22).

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

États d'une mission, communs aux modes : `SUCCESS` (critères obligatoires vérifiés sur le résultat intégré), `PARTIAL` (résultats utiles, critères manquants signalés), `BLOCKED`, `BUDGET_EXHAUSTED`, `CANCELLED`, `FAILED`.

### 3.4 Invariants communs (les invariants propres aux modes sont au §9)

1. Une tâche a au plus un responsable par révision.
2. Aucun commit sans bail valide, jeton courant, version attendue et mandat couvrant le périmètre.
3. Aucune activation sans réservation ; une fois le budget dépassé, aucune nouvelle activation (§8).
4. Aucune tâche `done` sans la preuve requise, selon le mode (tableau ci-dessous).
5. Aucune connaissance `validated` sans provenance.
6. La fin exige des critères validés, jamais un simple silence ni un message de satisfaction.
7. Un bail expiré rend la tâche reprenable ; il ne libère pas le créneau d'exécution chez le fournisseur, qui reste occupé tant que la fin du processus n'est pas établie.
8. Aucun texte produit par un modèle ne change un statut de connaissance sans passer par les règles de preuve.

**Validation d'un livrable**

| Exigence de la tâche | Solo | Délégation, Team, Hive |
|---|---|---|
| ordinaire | test déterministe, autocontrôle avec preuve, ou utilisateur | les mêmes, ou un autre agent |
| critique | test déterministe, autocontrôle avec preuve, ou utilisateur | autre agent ou utilisateur ; test exécuté par le moteur |
| revue par un autre agent indispensable | **impossible : le critère reste non satisfait et l'utilisateur en est informé** | autre agent seulement |

Solo ne recrute jamais implicitement un vérificateur.

### 3.5 Changement de mode (modèle prêt, implémentation reportée)

La mission, ses critères, ses tâches, ses preuves et ses connaissances ne dépendent pas du mode. Le changement est une commande de l'utilisateur, acceptée à un **point de synchronisation sûr** : aucune activation en cours ou `unknown`, aucune intégration ouverte. Elle réconcilie ensuite, dans une seule transaction :

| Élément | Réconciliation |
|---|---|
| activations | toutes terminées ou réconciliées (condition d'entrée) |
| baux | relâchés |
| tâches `leased`, `running`, `waiting` | reviennent à `ready` ou `blocked`, même révision |
| tâches `review` | restent ; la règle de validation du nouveau mode s'applique |
| agents et mandats | mandats clos ; identités, compétences et expérience gardées |
| sessions | marquées périmées ; reprise par point de reprise |
| ressources | budget et dépenses inchangés ; limites de concurrence du nouveau mode |

Chaque événement porte le mode sous lequel il a été produit, et le mode est un attribut modifiable de la mission.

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

Compétence estimée : `q = (a0 + s) / (a0 + b0 + s + f)`, `a0 = b0 = 2`, par domaine et par couple agent–modèle (T p.7). Cette estimation simple est gardée pour le prototype. Chaque observation conserve en plus la difficulté de la tâche, le domaine, le modèle, la qualité du résultat et la méthode de vérification, pour permettre plus tard une estimation plus représentative.

## 5. Mémoire collective

### 5.1 Portées et survie

| Portée | Contenu | Écrite par |
|---|---|---|
| agent | expérience, essais, notes | l'agent |
| mission (conversation) | observations, hypothèses, résultats locaux | tous les modes |
| projet | connaissances réutilisables dans le dépôt | le moteur, à la clôture |
| globale | méthodes généralisables, sans donnée privée | sur accord explicite de l'utilisateur |

Les connaissances survivent au changement de conversation, d'agent, de fournisseur et de mode : elles sont dans la base du projet, pas dans une session.

**Promotion vers le projet, à la clôture d'une mission :** les assertions `validated` et `supported`, les échecs documentés et les contradictions non résolues, **chacune avec son statut**. Les `candidate` restent dans leur mission et ne sont cherchées que sur demande (divergence 12). Chaque assertion garde son statut, sa provenance et ses conditions de validité.

Les assertions `rejected`, `stale` et `superseded` sont conservées comme historique. Elles ne sont jamais injectées par défaut comme des faits utilisables ; une recherche explicite les montre avec leur statut.

### 5.2 Assertion

```js
/** @typedef Claim {
 *  id: string, revision: number, scope: 'agent'|'mission'|'project'|'global',
 *  kind: 'fact'|'result'|'method'|'decision'|'hypothesis'|'failure',
 *  text: string,
 *  status: 'candidate'|'supported'|'validated'|'disputed'|'rejected'|'stale'|'superseded',
 *  conditions: object,        // obligatoire pour 'validated' : versions, jeu de données, tolérance
 *  validFor: {codeRevision?: string},
 *  provenance: {event: string, actor: string, mode: string},
 *  evidence: string[],        // tests, fichiers par empreinte, sources
 *  links: {type: 'supports'|'contradicts'|'supersedes'|'derived_from'|'related_to', to: string}[],
 *  review?: {method: 'executable_test'|'independent_review'|'source'|'user', reviewer: string},
 *  reviewAfter?: number } */
```

| Type | Preuve exigée pour dépasser `candidate` (S p.15) |
|---|---|
| fait logiciel | fichier et révision, test ou inspection reproductible |
| résultat expérimental | données, configuration, commande, résultat, incertitude |
| décision | auteur habilité, options, critères, justification |
| hypothèse | reste `candidate` avec son protocole de vérification |
| échec | conditions exactes, symptôme, limites |

**Qui peut valider :** `supported` = un élément probant identifiable (fichier ou source cités, exécution, verdict, décision de l'utilisateur) ; un simple rapport, même concordant, laisse l'assertion `candidate` (§23). `validated` = un test exécuté par le moteur, un contrôle d'un autre agent, une source externe vérifiée, ou l'utilisateur. Une auto-confirmation ne valide rien, même en Solo ; l'accord de plusieurs agents non plus. Une contradiction ne dégrade une connaissance que si elle est étayée : une contradiction sans preuve reste une assertion `candidate` liée par `contradicts`, et la connaissance visée garde son statut. Elle passe en `disputed` seulement si la preuve adverse est au moins aussi crédible que la sienne (test exécuté ou utilisateur > autre agent ou source vérifiée > preuve rapportée par l'auteur > aucune) **et** si les conditions de validité des deux sont compatibles ; deux résultats obtenus sous des conditions différentes coexistent. Un fichier cité qui change les rend `stale` ; une correction crée une révision liée ; les rejets restent consultables. Les mises à jour concurrentes exigent la révision attendue.

### 5.3 Paquet de contexte

Assemblé par le moteur. Cible : 8 000 tokens **ajoutés par MYRMIND** (S p.14), hors enveloppe du fournisseur.

| Part | Cible |
|---|---|
| règles et objectif | 1 400 |
| tâche, plan local, messages adressés | 1 100 |
| assertions pertinentes | 3 000 |
| preuves et échecs | 1 500 |
| réserve | 1 000 |

Classement `a·pertinence + b·validité + c·fraîcheur − d·distance`, sélection gloutonne par score sur coût. Les contraintes, les contradictions non résolues et les dépendances critiques sont toujours incluses ; si elles dépassent le budget, l'action est découpée ou des références paginées sont données, jamais de coupe silencieuse. Les identifiants lus et leur révision sont journalisés.

**Recherche automatique.** Dans les quatre modes, y compris Solo, le moteur cherche les connaissances pertinentes et les met dans le contexte avant chaque activation, sans attendre que le modèle le demande. L'ampleur suit la tâche : rien à chercher pour un échange sans tâche, les seules contraintes et contradictions pour une tâche simple, la totalité des parts ci-dessus pour une tâche complexe. Les outils du wiki servent à approfondir.

**Consolidation sélective.** Le moteur enregistre sans LLM ce qu'il observe (livraisons, verdicts, échecs, fichiers et empreintes). Une consolidation par un modèle n'a lieu que sur un déclencheur (clôture de mission, contradiction ouverte, accumulation de `candidate` au-delà d'un seuil), jamais après chaque action.

### 5.4 Le wiki dans les quatre modes

Le wiki est le substrat cognitif fondamental de MYRMIND : la même base sert les quatre modes, et changer de mode dans une conversation garde la mission et ce qu'elle a appris. L'onglet Wiki montre les portées mission, projet et globale, avec le statut de chaque assertion.

| Mode | Qui consulte | Qui publie | Ce que le moteur enregistre sans compter sur la consigne |
|---|---|---|---|
| Solo | l'agent du chat, contexte automatique puis outils | l'agent du chat | journal des activations et fichiers modifiés ; aucune assertion déduite automatiquement |
| Délégation | l'orchestrateur ; les sous-agents sur l'instantané de leur lot | l'orchestrateur seul, à la jointure | chaque rapport devient des assertions en attente, liées au lot (§9.4) |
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
 *  start(req: {activation: string, model: string, effort: string, system: string, prompt: string, tools: string[],
 *              cwd: string, permissions: object, session?: Handle, deadlineMs: number}): void,
 *  next(until: number): Promise<null|{activation: string, status: 'ok'|'error'|'limit'|'timeout', text: string,
 *              session?: Handle, usage: Usage}>,     // la prochaine fin, ou null à l'échéance
 *  probe(activation: string): 'running'|'ended'|'unknown',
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

`start` puis `next` séparent le lancement, enregistré avant, de la fin : le même runtime sert une horloge logique et de vrais processus, et `probe` sert à la reprise après panne.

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

- **Budget, limite souple :** réservation d'une estimation avant chaque activation, réconciliation après. L'admission compte les dépenses, **les réservations non consommées des activations en cours ou `unknown`** et la nouvelle estimation. Un usage inconnu est débité à hauteur de la réservation et marqué comme non mesuré. À 85 %, seules la validation et la clôture démarrent encore ; à 100 %, plus aucune nouvelle activation. Les activations en cours finissent, et le dépassement réel est enregistré. L'utilisateur peut relever le budget ou annuler.
- **Créneaux :** un bail est logique, un créneau est physique. Expiration du bail : la tâche redevient reprenable. Libération du créneau : seulement quand la fin du processus est établie ; une activation perdue ou `unknown` le garde.
- **Baux :** 120 s, renouvelés par le runtime tant que le processus de l'agent vit ; une sortie arrivée avec un jeton périmé est conservée en trace sans être appliquée (H p.21).
- **Fichiers :** verrou par chemin ; worktree git par activation d'écriture quand le projet est un dépôt, puis intégration ; sinon écriture directe sous verrou et contrôle du périmètre après coup.
- **Fin :** un des états de mission du §3.3.
- **Reprise :** relire les projections, expirer les baux, réconcilier les activations en vol, réévaluer l'éligibilité.

### 8.1 Permissions appliquées et permissions déclaratives

Une permission déclarée est une politique de décision, pas une barrière de sécurité (S p.18). Chaque droit porte l'un des trois niveaux des PDF, et le mécanisme qui le tient :

| Niveau | Mécanisme | Ce qui est tenu |
|---|---|---|
| `enforced` | `engine` | état, tâches, wiki, messages |
| `enforced` | `os` | bac à sable Codex : lecture seule, ou écriture limitée à l'espace de travail entier |
| `enforced` | `client` | liste d'outils et mode de permission de Claude |
| `advisory` | `detected` | périmètre de fichiers d'un mandat, contrôlé après coup |
| `advisory` | `declared` | simple consigne |
| `unavailable` | — | l'adaptateur ne peut ni imposer ni contrôler |

```js
/** @typedef Right { action: string, scope: string, level: 'enforced'|'advisory'|'unavailable',
 *                   mechanism?: 'engine'|'os'|'client'|'detected'|'declared' } */
```

En **mode strict**, une action dont le confinement requis n'est pas `enforced` est refusée. Une détection après coup n'annule ni un envoi réseau ni une suppression hors dépôt. Un worktree git est un espace de travail distinct, **pas un bac à sable**. Le bac à sable de Codex ne couvre pas les serveurs d'outils.

**Règle :** une restriction n'est jamais qualifiée `enforced` si un processus disposant d'un shell non confiné peut la contourner. Cela vaut aussi pour les gardes du moteur : un agent qui peut lire ou écrire `.myrmind/` par son shell contourne les outils. Le niveau se calcule donc à partir des capacités réelles de l'adaptateur (shell, confinement des lectures et des écritures), il ne se déclare pas.

### 8.2 Ce qui est garanti, ce qui ne l'est pas

| Limite | Nature |
|---|---|
| nombre d'activations, concurrence, quotas internes, transitions d'état | stricte |
| plafond de tokens par API | stricte seulement si le fournisseur l'applique |
| budget d'un abonnement | souple : un appel parti peut dépasser |
| durée | stricte si le processus peut être arrêté, sinon effets à réconcilier |
| périmètre de fichiers | détecté après coup, sauf bac à sable |

## 9. Contrats des modes

| Module du socle | Solo | Délégation | Hive | Team |
|---|---|---|---|---|
| événements, usage, journal | oui | oui | oui | oui |
| connaissances (wiki) | oui | oui | oui | oui |
| adaptateurs et sessions | oui | oui | oui | oui |
| tâches, baux, verrous | plan d'un seul agent | oui, graphe sans cycle et lots | oui | oui |
| messages entre agents | non | non (rapport à l'orchestrateur) | oui | oui |
| population et recrutement | non | sous-agents par mandat | population élastique | postes et mandats |
| qui décide | l'utilisateur et l'agent du chat | l'orchestrateur | les agents | l'orchestrateur et les responsables |

Les quatre modes sont des `Strategy` du même moteur.

```js
/** @typedef Strategy {
 *  id: 'agent'|'subagents'|'squad'|'hive',
 *  onGoal(goal: Goal, view: View): Command[],
 *  onEvent(event: Event, view: View): Command[],
 *  proposeActivations(view: View, capacity: number): ActivationRequest[],
 *  canTransition(command: Command, view: View): {ok: boolean, why?: string},
 *  tools(agent: Agent): ToolName[],
 *  terminal(view: View): null|MissionState } */

/** @typedef ActivationRequest {
 *  agent: string, action: 'explore'|'produce'|'verify'|'repair'|'consolidate'|'reply'|'discuss'|'organize',
 *  task?: string, thread?: string, needs: {competencies: object, difficulty: number}, reason: string } */
```

`view` est en lecture seule ; les stratégies renvoient des commandes que le moteur contrôle. `canTransition` porte les interdits propres au mode : ils sont tenus par le moteur et les outils, pas par une consigne.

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

### 9.3 Solo (`agent`)

`S(t) = (objectif, plan, identité unique, artefacts, connaissances, journal, budget, baux et sessions)` (S p.4).

- Le chat **est** l'agent : il interprète la demande, tient un contrat de mission révisable (critères, hypothèses visibles), planifie, agit, vérifie. Le moteur filtre les actions interdites ; il ne décide rien.
- **Rien n'est imposé à un modèle qui se conduit lui-même** (Claude Code, Codex) : le contrat et le plan s'enregistrent par des outils (`mission.set`, `plan.update`) qu'il utilise quand la tâche le justifie.
- **Une seule unité de décision.** Des outils, des calculs et des processus techniques parallèles sont permis, aucune autre instance LLM autonome. Les sous-agents natifs sont désactivés (décision du 16 décembre 2026) :

| Fournisseur | Moyen | Niveau |
|---|---|---|
| API et locaux (dsh, puis adaptateur) | outils de sous-agents non fournis (déjà le cas, `lib/config.js`) | `enforced` sans shell ; `advisory` avec |
| Claude Code | `--disallowedTools` sur les outils de sous-agents, d'équipe et de tâches de fond | `advisory` : un shell peut lancer `claude` |
| Codex | `--disable multi_agent` (option acceptée par codex-cli 0.172 ; effet sur les outils du modèle à vérifier) | `advisory` : un shell peut lancer `codex` |

  La vérification de l'effet réel demande un appel à un modèle : phase 7. Appliqué au mode Solo actuel à ce moment-là, pas avant.
- Session `hybrid` ; état `READY, ACTIVE, WAITING_TOOL, WAITING_USER, PAUSED, COMPLETED, FAILED, CANCELLED`.
- **Anti-boucle** (S p.9) : empreinte action + état + erreur ; sans progrès vérifié sur 4 actions et après 2 répétitions, signaler et changer d'approche. Imposable seulement au moteur MYRMIND (API, simulateur) ; avec un client d'abonnement, signalé après coup.
- Une critique par le même agent n'est pas une validation indépendante.

| Invariant testé | Attendu |
|---|---|
| deux activations concurrentes | une seule |
| demande d'agent, message à un agent | refus |
| reprise de session, changement de modèle | même identité, même mandat |
| crash après un outil | réconciliation avant nouvelle exécution |

### 9.4 Délégation (`subagents`)

Communication en étoile : orchestrateur ↔ sous-agents, aucun arc entre eux (D p.4).

- L'orchestrateur est la seule autorité de recrutement, d'affectation et d'intégration. Il fait lui-même une action moins chère que sa délégation, et le journalise ; zéro sous-agent est possible.
- **Graphe de tâches sans cycle**, avec `readSet`, `writeSet`, critères et révision de base. Deux tâches sans dépendance sont incompatibles si leurs écritures se croisent.
- **Effectif :** `n* = min(nmax = 4, tâches prêtes compatibles, créneaux fournisseur, créneaux budget)` ; 2 reprises au plus par mandat.
- **Sous-agent :** profil composé pour le mandat, identité tant que le mandat est actif, session `hybrid`, pas d'auto-recrutement. Il peut demander une précision à son parent.

**Isolation par lot** (D p.11, p.16) :

1. au lancement, le lot fige une **révision de connaissances** et une révision des fichiers ;
2. `wiki_search` et `wiki_read` d'un sous-agent ne répondent que sur cet instantané : assertions validées et étayées, échecs documentés, contradictions ouvertes ;
3. ce qu'un sous-agent affirme est **mis en attente** : visible de lui et de l'orchestrateur seulement ;
4. à la jointure, l'orchestrateur contrôle schéma, identité, révision de base, périmètre, empreintes et critères ; il accepte, accepte en partie, rejette ou relance ; les tests intégrés passent ; puis il publie, ce qui crée la révision suivante ;
5. un résultat utile à un autre sous-agent lui parvient par un nouveau mandat ou un nouveau lot.

| Élément d'isolation | Niveau |
|---|---|
| outils du wiki et messagerie | `enforced` (moteur) sans shell non confiné ; `advisory` sinon |
| écritures croisées | `enforced` seulement avec un bac à sable limitant l'écriture au worktree du sous-agent ; sinon worktree = organisation du travail, `advisory` |
| lecture des fichiers des autres | `advisory` sans confinement des lectures |
| base `.myrmind/`, journaux et dossiers des autres | `advisory` : un sous-agent qui a un shell peut les lire. Ils sont tenus hors de son worktree, et l'interface le signale |

```js
/** @typedef WorkerResult { task: string, worker: string, baseRevision: string,
 *  status: 'completed'|'partial'|'failed', artifacts: string[], claims: string[],
 *  acceptance: {id: string, result: 'pass'|'fail'|'unknown', evidence?: string}[],
 *  blockers: string[], limitations: string[] } */
```

| Invariant testé | Attendu |
|---|---|
| sous-agent → sous-agent | refus, journalisé |
| sous-agent qui en crée un autre par une commande du moteur | refus |
| lecture des ajouts en attente du lot par un autre | refus |
| deux patchs en conflit | pas de fusion silencieuse |
| lot terminé | publication par le parent, révision suivante |

## 10. Simulateur et expérimentation

- Adaptateur `scripted` : agents fictifs dont le succès suit `logistic(a + b·compétence − c·difficulté + d·connaissance)` (H p.26), horloge logique, graines. Il exécute le **même moteur** que le réel.
- **Deux sortes de vérifications, à ne pas confondre :** les *tests déterministes du moteur* (invariants, concurrence, reprise, idempotence, rejeu) affirment un comportement exact ; les *simulations stochastiques d'agents* donnent des distributions sur des hypothèses, et ne prouvent rien sur de vrais modèles.
- **Aucun avantage arbitraire.** L'effet du wiki, de la communication, de la revue et le coût d'organisation sont des paramètres, **nuls ou identiques pour tous les modes par défaut**, désactivables et journalisés. Le simulateur mesure leurs conséquences sous l'hypothèse choisie ; il ne les établit pas.
- **Comparateurs :** les quatre modes, `agent` (Solo), `subagents` (Délégation), `squad` (Team) et `hive`, puis leurs variantes (Team fixe ou dynamique, avec et sans débat ; Hive avec et sans messages ; avec et sans wiki), à tâches, compétences, outils et budget identiques (H p.27, T p.28). Jusqu'aux phases 4 ter, 5 et 6, chaque mode n'y est représenté que par une politique minimale qui respecte ses contraintes de structure : les écarts mesurés ne classent pas les stratégies.
- **Rejeu :** graine, horloge logique, paramètres, décisions (commandes acceptées et refusées) et résultats sont journalisés. Le rejeu du journal reconstruit le même état ; la même graine et les mêmes paramètres reproduisent le même journal.
- Sorties par exécution : succès réel (oracle caché) et succès déclaré, coût, durée, population, reprises, puis messages et contradictions quand ils existeront.
- Drapeaux à terme : `signals.evaporation, signals.diffusion, adaptation, messaging, wiki, review.independent, sessions.strategy, population.elastic, team.debate`.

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
| 0 | Commits de restauration (`95383a9`, `42308d8`) : **fait** | dépôt propre, rien de poussé | non |
| 1 | Audit détaillé, extraction des adaptateurs sans changer Solo | tests existants verts | non |
| 2 | Socle : événements, tâches, baux, budget, rejeu | invariants 1 à 4, 6 et 7 testés ; concurrence, reprise, idempotence ; rejeu identique | non |
| 3 | Simulateur et agents fictifs, politiques minimales des quatre modes | scénarios reproductibles par graine, pannes injectées | non |
| 4 | Connaissances et communication élémentaire | portées, statuts, boîte de réception, invariant 5 | non |
| 4 bis | Wiki du socle branché sur Solo et Délégation ; import des pages existantes comme notes de mission | une conversation retrouve son wiki en changeant de mode ; une assertion validée est relue dans une autre conversation | **oui** |
| 4 ter | Stratégies Solo et Délégation dans le simulateur | invariants des §9.3 et §9.4, isolation par lot | non |
| 5 | Hive minimale | population 1→N, signaux, choix numérique, dans le simulateur | non |
| 6 | Team minimale | recrutement, mandats, affectation, blocage, dans le simulateur | non |
| 7 | Adaptateurs réels et sessions ; interface | une mission réelle par mode ; usage mesuré par stratégie de session | **oui** |
| 8 | Comparaisons | tâches à tests cachés, budgets égaux, répétitions | **oui** |
| 9 | Diffusion, adaptation, profils sociaux, confiance, coalitions | un mécanisme à la fois, avec ablation | oui |

Jusqu'à la phase 6, les modes actuels restent ceux que l'on utilise, avec en plus le wiki du socle pour Solo et Délégation dès la phase 4 bis. Le nouveau moteur s'active par `orchestrator.engine: "core"`. Hive puis Team basculent après la phase 8 ; l'ancien code est alors supprimé.

**Points de restauration :** `95383a9` (0.3.63) et `42308d8`, non poussés. Solo et Délégation gardent leur mécanisme actuel jusqu'à ce que leurs tests d'invariants passent sur le socle.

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
| 8 | Statuts différents selon les PDF (`contradicted`, `disputed`, `contestée`, `vérifiée`, `supported`) | un seul jeu : `candidate, supported, validated, disputed, rejected, stale, superseded` | une base commune | traduction à maintenir dans l'interface |
| 9 | Hive H p.11 : plafond 8 ; parfois 32 en simulation | 8 en réel, et `maxParallel` du fournisseur | modèles gratuits : environ 5 requêtes | — |
| 10 | Diffusion, adaptation, génome social, coalitions | interfaces présentes, désactivées | calibrer le modèle minimal d'abord (H p.29) | — |
| 11 | Modèles par API et locaux | interface fixée maintenant, intégration après la phase 8 | leur boucle d'outils vit aujourd'hui dans dsh | pas d'essaim gratuit avant |
| 12 | Portée projet : connaissances validées (S p.13) | aussi les `supported`, les échecs et les contradictions, avec leur statut | sans cela, presque rien ne survivrait quand le moteur n'exécute pas les tests (divergence 5) | un lecteur peut prendre un `supported` pour acquis |
| 13 | Test exécutable relu par le moteur (S p.13) | seulement avec « Full access » ; sinon le résultat rapporté par son auteur reste `supported` | même raison que la divergence 5 | en Solo, peu d'assertions deviennent `validated` sans vous ou un autre agent |
| 14 | Instantané isolé (D p.11) | isolation imposée pour le wiki et les messages, déclarative pour la lecture de fichiers | les clients d'abonnement n'isolent pas la lecture | contamination possible entre sous-agents |
| 15 | `proposeActivation` au singulier (S p.21) | `proposeActivations` rend un lot | Délégation et Hive activent en parallèle | — |
| 16 | Adaptateur à une seule méthode `run` (v0.3 de cette spécification) | `start`, `next`, `probe` | une horloge logique et la reprise après panne demandent de séparer le lancement de la fin | contrat à trois méthodes au lieu d'une |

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

| Sous-agents natifs en Solo | désactivés ; outils, calculs et processus parallèles restent permis |
| Portée projet | `validated`, `supported`, échecs et contradictions pertinentes, avec statut, provenance et conditions |
| Langage | JavaScript ESM, JSDoc, types vérifiés en CI |
| Base | `node:sqlite`, prérequis documentés |
| Délégation | isolation par lot |
| Validation en Solo | pas de vérificateur recruté (§3.4) |
| Recherche dans le wiki | automatique et proportionnée dans les quatre modes (§5.3) |
| Changement de mode | contrat au §3.5, implémentation reportée |

## 15. Écarts entre les PDF et le code actuel (0.3.63)

| N° | Aujourd'hui | Cible | Phase |
|---|---|---|---|
| 1 | En Solo, Claude Code garde son outil de sous-agents (`vscode/solo.js` ne l'interdit pas), Codex sa fonction `multi_agent` | une seule unité de décision : désactivés (§9.3). **Cela retire une capacité actuelle** | 7 |
| 2 | Solo reprend toujours la session (`stateful`) | `hybrid`, avec point de reprise | 7 |
| 3 | Délégation : la consigne dit « pas de wiki » et `wiki.md`, ajoutée ensuite, demande de donner des pages aux agents | outils du wiki et instantané | 4 bis |
| 4 | Aucune isolation de lot : les sous-agents lisent le même dossier en cours de modification | §9.4 | 4 ter, 7 |
| 5 | Ni `writeSet`, ni graphe, ni rapport structuré ; l'indépendance est demandée par la consigne | contrôlés par le moteur | 4 ter |
| 6 | Sous-agents Claude sans outil de sous-agents (liste d'outils) ; fournisseurs « gérés par le client » : profondeur non contrôlée | refus tenu ou signalé `advisory` | 7 |
| 7 | Wiki : pages libres par conversation, sans statut, preuve ni portée | assertions, quatre portées, pages en vue | 4, 4 bis |
| 8 | Aucune connaissance ne passe d'une conversation à l'autre | portée projet | 4 bis |
| 9 | Aucun budget en Solo ni en Délégation | limite souple commune | 7 |
| 10 | Hive : besoins et castes, sans signaux, seuils ni population élastique | §9.1 | 5 |
| 11 | Team : grades, forum et tickets, sans compétences mesurées ni mandats versionnés | §9.2 | 6 |

## 16. Vision CORE : efficience cognitive

CORE fixe la finalité : la valeur vérifiée produite au regard de tout ce qu'elle a coûté, tentatives échouées comprises (C p.5). L'organisation, la mémoire et l'allocation des ressources en sont les trois leviers. Il complète les quatre documents et ne les remplace pas. Les mécanismes qu'il décrit sont une cible, rien n'en est implémenté hormis le coût par succès dans le simulateur.

### 16.1 Ce qu'il ajoute

| Élément | Contenu | Module |
|---|---|---|
| Registre des ressources (C p.7) | modèle, accès, fournisseur et adaptateur distincts ; capacités déclarées, puis qualité **observée** par domaine et difficulté, avec effectif et date ; identifiants secrets hors wiki et traces | `core/registry` |
| Descripteur d'action (C p.6) | volume, complexité, expertise, nouveauté, criticité, vérifiabilité, réversibilité, dépendances ; versionné, avec son incertitude | `core/router` |
| Cognitive Router (C p.8-10) | 1. une procédure déterministe suffit-elle ? 2. éliminer les accès interdits ou incapables ; 3. classer `U = q̂ − λC·ĉ − λD·d̂ − λR·r̂ − λO·ô` ; 4. réserver ; 5. exécuter et mesurer ; 6. réévaluer sans boucler. Il ne décide ni de la population ni du succès, et explique son choix et ses rejets | `core/router` |
| Contraintes et préférences | local seulement, pas de transfert, exigence de qualité : contraintes strictes qu'aucun repli n'assouplit ; qualité, économie, rapidité : pondérations | `core/router`, `permissions` |
| Repli (C p.9) | quota : autre accès au même modèle ; raisonnement : autre modèle ou découpage ; donnée manquante : l'acquérir ; permission refusée : jamais de contournement | `core/router` |
| Époque d'organisation (C p.16) | un changement de mode ouvre une nouvelle époque ; les écritures tardives de l'ancienne sont refusées | complète le §3.5 |
| Protocole (C p.17-19) | hypothèses H1 à H6, jeux de calibrage et de test séparés, coût par succès sur toutes les tentatives, effectif maximal et effectif mobilisé journalisés | `sim/` |

### 16.2 Plan proposé

Le §12 suit déjà les étapes 1 à 4 de CORE (C p.20). S'ajoutent : le registre dès la phase 7 (avec les adaptateurs), une phase 7 bis « routage à règles configurables, testé à budget égal », l'apprentissage en phase 9, la sélection automatique de mode en dernier. Aucun routage appris avant des observations réelles.

### 16.3 Écarts entre CORE et le socle actuel

| N° | CORE | Socle des phases 2 et 3 | Quand |
|---|---|---|---|
| C1 | une action déterministe s'exécute sans modèle | toute activation exige un modèle et une réservation d'au moins 1 | phase 4 |
| C2 | époque d'organisation | les jetons de bail écartent les écritures tardives sur les tâches, rien d'autre | avec le changement de mode |
| C3 | registre : version et accès du modèle | les observations ne gardent qu'un nom de modèle | phase 7 |
| C4 | descripteur d'action | difficulté, domaine et criticité seulement | phase 7 bis |
| C5 | coût financier, énergie, délai dans l'objectif | tokens pondérés et durée seulement | phase 7 |

## 17. Décisions de la phase 4 (v0.7)

### 17.1 Action et appel à un modèle

Une **action** n'est pas un **appel à un modèle**. Elle est `deterministic`, `procedural`, `instrumental`, `cognitive`, `hybrid` ou `human`. Seules `cognitive` et `hybrid` utilisent un modèle, des tokens et un créneau de modèle ; toutes passent par le journal, les permissions, les budgets (tokens ou temps d'outils), la validation et la reprise. L'invariant de Solo porte sur les appels à un modèle : des outils peuvent tourner à côté. Un verdict `test` désigne l'exécution terminée qui l'a produit.

### 17.2 Contrat du Cognitive Router

`core/router.mjs` définit les exigences d'une action, la description d'une ressource (sans identifiant secret), les contraintes strictes et la réponse du routeur avec les ressources refusées et pourquoi. La règle de départ prend la première ressource admissible. Le moteur vérifie l'admissibilité à **chaque** activation : un repli ne peut pas la contourner. Le choix par score (§16.1) reste à faire après les adaptateurs réels.

### 17.3 Ce qui est distinct chez une tâche

| Notion | Libérée |
|---|---|
| bail d'exécution | à la livraison ou à l'expiration |
| verrou sur les fichiers | à l'acceptation ou au refus ; **dès la livraison** si la validation exigée est impossible dans le mode (état `parked`) |
| responsabilité | jamais : le producteur reste enregistré |
| dépendance de validation | à l'acceptation seulement |

Une tâche `parked` garde l'exigence de preuve. Si une autre tâche prend ensuite ses fichiers, elle ne peut plus être acceptée en l'état : il faut la rouvrir.

### 17.4 Connaissances

- **Force d'une preuve :** 0 aucune ; 1 rapport de l'auteur ; 2 rapport d'un autre, ou revue indépendante ou source ; 3 test exécuté (rapporté par le moteur seul) ou utilisateur.
- **Statut dérivé, jamais écrit à la main**, recalculé à chaque changement. Une objection sans preuve reste `candidate` et ne dégrade rien.
- **Version :** toute modification d'une assertion demande la révision lue ; une nouvelle révision repart sans preuve.
- **Recherche :** texte (BM25) et un pas le long des relations, score détaillé ; ni embeddings ni index plein texte.
- **Contexte :** construit avant chaque appel à un modèle, dans les quatre modes ; ce qui ne tient pas est listé par identifiant.
- **Consolidation sans modèle :** un verdict de refus produit un échec documenté. `consolidationDue` signale quand un appel à un modèle serait utile ; rien n'en lance.
- **Lot (Délégation) :** un sous-agent doit travailler dans un lot ; instantané figé à l'ouverture, ajouts en attente, publication par l'orchestrateur à la jointure.

## 18. Décisions de la phase 5 (v0.7)

### 18.1 Ce qui décide dans HIVE

| Composant | Fichier | Décide | Ne décide pas |
|---|---|---|---|
| Homéostasie | `strategies/hive/homeostasis.mjs` | nombre d'agents éveillés (`N* = min(8, budget, travail indépendant)`, hystérésis 2/3) | qui fait quoi |
| Choix d'un agent | `strategies/hive/agent.mjs` | réceptivité `S²/(S²+θ²)`, utilité, softmax avec repos | pour un autre agent |
| Signaux | `strategies/hive/signals.mjs` | dépôts sur événements, évaporation, planchers d'après l'état | un droit ou un verrou |
| Moteur | `core/` | refuse ce que deux agents ne peuvent tenir ensemble | l'affectation |

Au réveil ou à la création, l'homéostasie prend le profil le plus sensible au besoin dominant ; cela reste un choix de population, pas une affectation. Les agents libres choisissent l'un après l'autre dans un ordre tiré au sort : ce que l'un prend disparaît de la vue du suivant.

### 18.2 Recherche des connaissances, à terme

Recherche hybride : exacte (identifiants, fichiers), textuelle, parcours du graphe, puis vectorielle multilingue. Ces moyens se complètent et sont mobilisés selon le besoin, du moins coûteux au plus coûteux (CORE) ; une recherche vectorielle n'est lancée que si les autres ne suffisent pas.

### 18.3 Isolation logique, confinement physique

L'**isolation logique** porte sur les commandes du moteur : ce qu'un agent lit du wiki et des messages, ce qu'il peut écrire. Elle est tenue par le moteur. Le **confinement physique** porte sur les processus : fichiers, réseau, base. Il dépend du bac à sable de l'adaptateur (§8.1). La première ne vaut jamais le second.

### 18.4 Simulateur

Formes de problèmes : `mixed`, `sequential`, `parallel`, `interdisciplinary`, `uncertain`, `repetitive`, `evolving`. Hypothèses paramétrables, **toutes nulles par défaut** et sans valeur empirique : `d`, `repeatGain`, `reuseGain`, `misledPenalty`, `helpGain`, `contextSaving`, `maintenanceTokens`. `wiki: false`, `messaging: false` coupent les mécanismes.

## 19. Décisions de la phase 6 (v0.8)

### 19.1 Qui fait quoi dans TEAM

| Composant | Fichier | Décide | Ne décide pas |
|---|---|---|---|
| Orchestrateur | `strategies/team/index.mjs` | postes créés, attribution, transfert, arbitrage, réorganisation | ne produit ni ne relit |
| Membres | idem | exécuter leur mandat, demander de l'aide, débattre, relire un pair | ne recrutent pas, ne créent pas de tâche, ne s'attribuent rien |
| Postes | `strategies/team/posts.mjs` | compétences partiellement recouvrantes, priorités divergentes, mandat | |
| Éligibilité | `core/competency.mjs` | le moteur refuse une attribution hors compétence ou hors périmètre | le score n'est qu'un conseil |

Commandes ajoutées au noyau (`squad` seulement) : `task.assign`, `task.transfer` (le bail est révoqué d'abord), `mandate.set` (versionné), `agent.archive`, `decision.record` (options, critères, preuves, choix, désaccords ; écrite au wiki). Seul le titulaire d'une tâche peut en prendre le bail. Schéma de base : version 4.

### 19.2 Compétence et éligibilité

`q = (4 × déclaré + succès) / (4 + observations)`. Remplacé en §20.2 : `q` insuffisant ne suffit plus à interdire.

### 19.3 Le coût d'organisation est une hypothèse

La planification de l'orchestrateur est un appel `organize`, enregistré pour TEAM comme pour DELEGATION. Son coût relatif `coordinationFactor` vaut 0 par défaut et s'applique aux deux. L'effet d'un débat, `debateGain`, vaut 0 par défaut. `debate: false` le coupe.

## 20. Revue de cohérence (v0.9)

Détail : [revue de cohérence](revue-coherence-strategies.md) et [plan d'intégration](plan-integration-cognitive.md).

### 20.1 Trois niveaux de restriction

| Niveau | Contenu actuel | Tenu par |
|---|---|---|
| **Invariants du moteur** | règles de mode et topologie des messages, rôles, baux, écritures croisées, budget et concurrence, preuve requise, périmètre du mandat à la prise de bail, agent dormant ou archivé, compétence marquée stricte, contraintes d'accès aux ressources | refus de la commande |
| **Restrictions selon le confinement** | écriture hors périmètre, lecture, réseau, sous-agents natifs, accès à la base | bac à sable ou client de l'adaptateur ; sinon `advisory`, et refus en mode strict |
| **Orientations données aux agents** | tempéraments et priorités, compétences déclarées, consignes de mandat, droits et interdictions du profil non encore imposés | contexte et score ; aucune garantie |

Aucune orientation n'est présentée comme une protection.

### 20.2 Compétences

Trois enregistrements distincts : **requis** par la tâche et le poste, **déclaré** dans le profil, **observé** (observations vérifiées par agent, modèle et domaine). L'estimation `q` entre dans le score et le risque. Elle n'interdit que pour les domaines listés dans `strictCompetencies`. L'incapacité technique est traitée par les capacités de ressource (routeur).

### 20.3 Communication

Une infrastructure, une topologie par stratégie : SOLO aucune ; DELEGATION verticale seulement (résultats, blocages, précisions) ; TEAM et HIVE horizontale bornée.

### 20.4 Socle égal pour les quatre modes

La simplicité organisationnelle de SOLO et DELEGATION n'autorise aucun service dégradé : connaissances, routage, dimensionnement, validation, sessions, mesure et exécution déterministe sont communs. Ce qui manque manque aux quatre.

## 21. Phase 7 préparatoire (v1.0)

- **Preuve d'un accord** (`core/validation.mjs`) : méthode autorisée par la tâche, révision livrée, vérification terminée dont le moteur a enregistré le verdict, vérificateur distinct du producteur pour une revue indépendante. Seule la décision humaine se passe d'exécution.
- **Périmètre** (`core/publication.mjs`, `core/perimeter.mjs`) : avec `params.workspace`, rien n'est publié sans observation ; hors `writeSet` ou mandat, quarantaine. Détection, non confinement.
- **Routage** (`core/routing.mjs`) : éligibilité puis politique (`params.routing`), choisie par le runtime pour tous les modes. Inconnu n'est jamais gratuit. Aucun nom de fournisseur dans le moteur.
- **Sessions** (`core/sessions.mjs`) : `params.sessions` ; la session appartient à un agent et à une ressource, sans être son identité ; reconstruction depuis le journal et le wiki.
- **Adressage par compétence** : le moteur route un message, jamais une tâche.
- Schéma de base : version 5.

## 22. Solo et Délégation finalisés, registre et mesures (v1.1)

Vérifié avec des agents fictifs seulement. Là où cette section diffère du §7.3 ou du §9, elle prime.

### 22.1 Plan, arrêt et reprise (les quatre modes)

- **Révision** (`core/plan.mjs`) : `task.cancel` et `task.amend` par qui tient le plan (agent unique, orchestrateur, utilisateur ; personne en HIVE), avec un motif ; dépendances sans cycle, critères requis toujours couverts.
- **Absence de progrès** : la même empreinte de résultat rendue après un refus met la tâche en attente (`task.stalled`).
- **Quarantaine** : rien de l'appel n'est repris (ni livraison, ni connaissance, ni tâche découverte). Seul l'utilisateur rouvre (`task.reopen`), après inspection, avec `restored` ou `arbitrated`, une preuve et une note. La tâche repart en révision suivante ; l'incident reste au journal.

### 22.2 Solo et Délégation

- **Solo** : un seul appel à un modèle à la fois ; les actions déterministes ne sont pas des agents.
- **Délégation** : un mandat par tâche (chemins, capacités, révision de base, instantané du wiki, 2 essais, échanges avec le parent seulement) sans lequel aucun bail n'est donné. Jointure : dès deux livraisons qui écrivent, un contrôle d'intégration ; en échec, une tâche corrective. L'orchestrateur fait lui-même une tâche unique, ordinaire et sans lot ouvert (`plan.noted`, `direct`) ; `params.delegation.direct: false` le désactive.

### 22.3 Registre des ressources cognitives (`core/registry.mjs`)

| Dimension | Contenu | Origine |
|---|---|---|
| modèle | famille, version, encodage, capacités déclarées, contexte, efforts | `params.registry.models` |
| accès | modèle, fournisseur, adaptateur, type, capacités opérationnelles, contexte réduit, parallélisme, prix et devise, quota, matériel, données sortantes, confinement, estimations initiales par effort | `params.registry.accesses` |
| observé | appels, échecs, latence, tokens, verdicts par configuration | journal seul (`observed`) |

À la création de la mission, chaque accès est déplié en **configurations** `accès.effort`, que le Cognitive Router choisit ; le registre et les configurations sont journalisés. Une propriété non déclarée reste absente. Les efforts d'un même accès partagent son parallélisme. Aucune description ne contient d'identifiant secret.

### 22.4 Mesures (`core/measures.mjs`)

- `activation.finished` garde l'usage brut : `input`, `output`, `reasoning`, `cacheRead`, `cacheWrite`, `providerContext`, `durationMs`, `queueMs`, `cost {amount, currency}`, `quota {used, unit}`, `hardware {gpuMs, peakMemoryMb, energyJ}`, `source` (`measured`, `declared`, `estimated`, `simulated`). `context.built` donne le contexte ajouté par MYRMIND, estimé.
- Une somme dont un terme manque vaut `null` (`known` garde la part vue). Tokens par encodage, argent par devise, jamais additionnés entre eux. Coût estimé depuis le prix seulement si les tokens facturés sont connus.
- Indicateurs distincts par tâche acceptée : tokens, argent, latence, temps écoulé, énergie. Aucun score unique.
- Coûts ventilés en cognitif, organisationnel et documentaire selon l'action.
- Le budget en tokens pondérés (§8) reste un **plafond de sécurité**, pas une mesure d'efficience : ses poids comparent des unités qui ne le sont pas.

## 23. Ce que prouve quoi (avant la première expérience réelle)

- Un rapport (`report`) est conservé et ne soutient rien. Un fichier ou une source cités soutiennent ; le moteur ne juge pas leur pertinence.
- Un test réussi inscrit de lui-même un résultat `validated` : « telle révision de telle tâche a passé son test », avec l'exécution pour preuve. Il n'en déduit rien d'autre.
- Un refus reste un échec `supported`, établi par son verdict.
- `budget.maxModelCalls` plafonne les appels à un modèle à part des actions déterministes ; `params.weights` fixe la pondération du budget.

## 24. Modalités, organisation décidée par des modèles, panneau (v1.2)

**Modalités.** Une configuration est un accès, un effort et une modalité (`managed`, `native`, `hybrid`). `native` et `hybrid` offrent la capacité `tools` et ne comptent comme confinées que dans le bac à sable fourni par MYRMIND (`security.sandboxed`). Le routeur ne sait rien d'un fournisseur : il lit la capacité et le confinement. Un client à outils travaille dans une copie privée ; le moteur compare à l'original, n'applique que le périmètre de la tâche, signale le reste (quarantaine).

**Directives.** Une activation `steer` (orchestrateur d'équipe), `organize` avec vocabulaire, ou `decide` (agent de ruche) peut rendre des directives. `strategies/directives.mjs` les valide par la signification de leurs valeurs et les traduit en commandes de l'auteur de l'appel ; le moteur les juge comme toute commande (autorité, mandat, limites). Une directive refusée est inscrite (`directive.refused`) avec sa raison. Une décision individuelle de ruche (`intent.choose`) vaut jusqu'au prochain appel de l'agent (un repos : jusqu'à ce qu'un autre appel se termine). L'agent peut se mettre lui-même en dormance ; seul le moteur le réveille.

**Sollicitation.** `params.cognition.{team,hive,delegation}` = `rules` | `adaptive` | `always`. En `adaptive`, un modèle n'est appelé que sur : besoin non couvert, tâche refusée plusieurs fois, arbitrage (équipe) ; ambiguïté de l'utilité ou forte incertitude (ruche) ; tâche refusée trois fois (délégation). Une fois par situation, `maxSteers` (4) et `maxDecisions` (6) au plus.

**Délégation.** `benefit()` compare le temps gagné (durées par difficulté, répartition sur au plus quatre sous-agents) au coût (planification, mise en contexte), pondérés par `params.delegation`. Une tâche qui exige un regard indépendant est toujours déléguée. La décision et ses chiffres sont journalisées (`plan.noted`). Jointure : `joinCheck()` (conflits de fichiers, base dépassée, artefacts hors périmètre) ; un problème exige une tâche de correction couvrant les critères. `task.deliver` refuse un résultat qui n'est pas un objet de taille raisonnable à artefacts nommés.

**Panneau.** Le service (`describe`) expose agents, messages, appels, budget, routage et la vue propre à l'organisation ; l'extension ajoute pause (signal), arrêt, réglages persistés.

**Ce qui n'est pas fait.** Calibration des seuils, du coût de mise en contexte et du seuil d'ambiguïté ; adaptation des seuils individuels de la ruche ; assistance entre agents déclenchée autrement que par refus ou ordre ; contrôle de la pertinence des preuves par référence.

## 25. Mémoire du projet (v1.3)

**Propriété.** La mémoire appartient au projet. `app/storage.mjs` résout son emplacement : `<projet>/.myrmind/` (consentement « project ») ou `~/.local/share/myrmind/projects/<id>/` (« external » ou « later »). Le consentement est consigné par projet dans `~/.local/share/myrmind/projects.json` ; un dossier `.myrmind/` portant `store.json` vaut consentement (un projet déplacé le garde). `ensureStore` ne crée rien sans consentement. Identité = premier commit Git, sinon hachage du dossier ; aucune donnée ne contient de chemin du projet. Les homes des clients sont sous `~/.local/share/myrmind/clients/<id>/`, jamais dans le projet.

**Schéma.** `SCHEMA_VERSION` (6) est indépendant de la version de MYRMIND ; `store.json` porte un `format`. `core/db.mjs` lit la version avant d'écrire : plus récente, il s'arrête sans rien changer ; plus ancienne, il exige la migration. `core/migrate.mjs` : copie cohérente (`VACUUM INTO`), puis toutes les étapes dans une transaction, vérifiées (comptes par table, intégrité) avant `COMMIT`, sinon annulation ; l'étape 5→6 ajoute `evidence.judged`. Restauration : copie vérifiée, ancienne base conservée, schéma plus récent refusé.

**Preuves par référence.** Une preuve `file` ou `source` ne compte dans `strength()` que si `judged = 'relevant'`. `evidence.judge` : l'utilisateur, ou un agent qui n'est auteur ni de la référence ni de l'assertion (jamais en solo, jamais dans un lot). Un rapport n'est jamais jugé. Une nouvelle révision repart de zéro.

**Wiki Markdown.** `app/wiki.mjs` : un fichier par assertion consolidée (`---` métadonnées JSON `---` texte), empreinte du texte et des conditions ; secret détecté : non écrit. Import : tout en `candidate`, portée projet, auteur « user », origine et preuves d'origine en `report` (ne soutiennent rien) ; fichier modifié après export : refusé ; idempotent.

**Git.** `.myrmind/.gitignore` selon la politique (`private`, `share`, `none`), jamais écrasé s'il n'est pas de MYRMIND ; le `.gitignore` du projet n'est jamais modifié ; `gitExposure` signale ce qui serait commité. `config.json` refuse tout nom de champ ou toute valeur ressemblant à un identifiant.

**Protection.** `refused()` écarte tout chemin contenant un segment `.myrmind` ; les copies privées des clients à outils l'excluent ; un changement qu'un client y ferait n'est pas vu ni appliqué.

**Identité (v1.4).** Quatre notions : (1) la *mémoire*, identifiée par un UUID persistant `u-<uuid>` (registre `projects.json` v2 et `store.json`) ; (2) la *copie de travail*, son chemin réel (`entry.path`) ; (3) les *indices* (premier commit, hachage du dépôt distant) qui ne servent qu'à ordonner les propositions de rattachement ; (4) l'*emplacement* (`<projet>/.myrmind` ou `~/.local/share/myrmind/projects/<id>/`). Résolution (`entryOf`) : un chemin connu → sa mémoire ; sinon un `store.json` dans le projet dont l'identité est connue d'une copie qui existe encore → **duplicata** (aucune adoption, nouvelle identité au consentement, `copiedFrom` consigné) ; connue d'une copie disparue → **déplacement** (adopté, c'est son propre dossier) ; sinon identité d'une ancienne version (`g-…`/`p-…`) adoptée par le premier revendiquant seulement ; sinon aucune. Un projet hors du dossier ne retrouve jamais sa mémoire par déduction : `candidates()` propose les mémoires que plus aucune copie existante ne revendique (ordre : même remote, même premier commit, même nom) et `relink()` exige une confirmation (`replace`) et une copie dans `replaced/` si le projet a déjà des données. Un registre de version supérieure est refusé sans être réécrit.

**Modes d'origine.** Même décision, même emplacement : `vscode/memory.js` (une question, une réponse, `ensure`) alimente `Session.send(text, writable, files, store)` ; `MYRMIND_STORE` désigne le dossier de la mémoire pour le serveur du forum et le Hive (`forum/wikidir.mjs` : le dossier désigné par `current` doit être sous `<store>/wiki/<id>`). Sans mémoire autorisée, rien n'est écrit. Données d'une ancienne version (`wiki/`, `current`, base) : consentement dédié, refus sans suppression ni recréation, copie vérifiée proposée (`adoptLegacy`).

**Preuves (v1.4).** Trois dimensions : *pertinence* (`evidence.judged`), *validité* (statut de l'assertion), *étendue* (`extentOf` : `executed`, `fingerprint`, `judged`, `cited`, `reported`). Commande `file.observe` (moteur seulement, assertion `fact` uniquement, `quotes` non vide) : l'assertion déclare un fichier avec une empreinte (calculée par le moteur à l'assertion, jamais fournie par un modèle) ; `observeFiles` n'émet la commande que si la phrase se borne à dire que le fichier *contient* des littéraux cités (verbe d'observation, ≤ 14 mots hors citations, aucun mot de raisonnement), que l'empreinte est inchangée et que chaque littéral est dans le fichier ; preuve `file` d'auteur `engine`, force 2, pertinente sans juge, `ref` = `chemin@empreinte contains "…"`. Une interprétation, une méthode, une décision, une hypothèse ne sont pas soutenues ; empreinte différente → `files.changed` (`stale`). Jamais `validated` par ce chemin.

**Scratch (v1.5).** Les tickets, specs, état du Hive, leçons, pièces jointes et journaux des modes d'origine sont dans `<mémoire>/scratch/` (`scratchDir`, `MYRMIND_STORE`) ; sans cette variable (moteurs lancés à la main) ils restent dans `<projet>/.scratch`. Un `.scratch/` existant est copié une fois, vérifié (`adoptScratch`), jamais supprimé. `scratch` fait partie des chemins privés (jamais partagés par Git).

**Données internes (v1.6).** Règle : toute donnée interne créée dans un projet passe par `app/storage.mjs` et le consentement unique (inventaire : `docs/inventaire-donnees-internes.md`). `.forum/` → `<mémoire>/forum/` (`forumDir`, privé par défaut ; `FORUM_DIR` et `MYRMIND_STORE` portés par l'extension). `adoptInternal` copie une fois `.scratch/` et `.forum/` (empreintes vérifiées, original conservé). `PRIVATE_PATHS` : `scratch`, `forum`, `wiki`, `current` s'ajoutent aux chemins jamais partagés ; la politique *share* ne partage que `knowledge/`, `config.json`, `store.json`. Wiki par opérations de MYRMIND : `wiki_read(page)`, `wiki_write(page, text, mode)` du serveur du forum (nom de page sans dossier, 20 000 caractères, secrets refusés, index et journal tenus par le programme, hors périmètre d'un projet sans permission supplémentaire).
