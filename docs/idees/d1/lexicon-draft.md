# MYRMIND lexicon — provisional draft (D1)

> **Provisional.** Properties of *agent* marked in the identifier column are implemented (`core/agents.mjs`); the rest are general concepts. Proposed text for validation; not yet the lexicon reachable from the documentation index. Technical identifiers (settings, values, events) are **not renamed**: the lexicon only fixes the words used to talk about them.

**Definition.** MYRMIND is an open-source, provider-independent tool for orchestrating agents powered by large language models (LLMs).
**Motto.** Exploring when, how, and whether AI agents should work together.

| Term (French) | Meaning | Technical identifier | Do not say / confuse with |
|---|---|---|---|
| **Organisation** (organisation) | how agents are arranged to work: SOLO, DELEGATION, TEAM, HIVE | `mode` (code, `myrmind.*` historical) | "mode" alone; ADAPTIVE is **not** a fifth organisation |
| **Execution modality** (modalité d'exécution) | how an agent acts on the project: `managed` (no tool), `hybrid` (client tools, read-only copy), `native` (client tools, writable private copy) | `modality`, `myrmind.modality` | "hybrid session policy" is another thing |
| **Session policy** (politique de session) | whether an agent's conversation is kept between calls | `myrmind.sessions` | execution modality |
| **Resource selection policy** (politique de sélection des ressources) | how a model or access is chosen for an activation: `fixed`, `first`, `multi`, `adaptive` | `routing`, `myrmind.routing` | "routing" in prose without this gloss; `adaptive` here is a heuristic, not an ADAPTIVE mechanism |
| **Cognitive decision policy** (politique de décision cognitive) | who decides the organisation's moves: `rules`, `adaptive`, `always` | `cognition`, `myrmind.cognition` | the ADAPTIVE approach |
| **Cognitive adaptation (ADAPTIVE)** (démarche et mécanismes d'adaptation cognitive) | the research approach and its mechanisms (context, selection, differential; routing not implemented) | `core/adaptive.mjs` | an organisation; a guaranteed saving |
| **ADAPTIVE mechanism activation state** (état d'activation) | `off`, `observe`, `on`, per mission, default `off` | `adaptive.<mechanism>` | the `adaptive` values of routing or cognition |
| **Permission level** (niveau d'autorisation) | `project`, `auto`, `full`: which execution modalities are allowed | `permissions` | a sandbox setting: it chooses modalities, the confinement is the same |
| **Agent** (agent) | a persistent participant in a mission: it has an identity, a profile, a role, optional mandate, a state, responsibilities, activations and possibly sessions; it mobilises cognitive resources but is not one | `agent.create`: `id`, `role`, `parent`, `profile` (`mandate`); state `available`/`dormant` | a model; a role alone; a call sequence |
| **Agent profile** (profil) | what characterises an agent beyond its role (for instance its mandate) | `profile` | — |
| **Role** (rôle) | the position an organisation gives: `chat` (SOLO), `orchestrator`/`worker` (DELEGATION), `orchestrator`/`member` (TEAM), `peer` (HIVE) | `RULES[mode].roles` | profile |
| **Activation** (activation) | one start of an agent's operation: reserved, run, settled; cognitive, deterministic or hybrid | `activation.*` | a message |
| **Task** (tâche) | a unit of work with dependencies, an assignee or lease, and verdicts | `task.*` | mandate |
| **Mandate** (mandat) | the written scope, constraints and allowed exchanges given to a member or sub-agent, versioned | `mandate.set` | role |
| **Evidence** (preuve) | what an assertion is backed by (`self`, `engine-check`, `independent-review`, `user`) | `proof` | a log |
| **Knowledge** (connaissance) | what is kept for later missions: wiki and reports, weighed, never instructions | wiki services | the journal |
| **Workspace** (espace de travail) | the project directory, or its private copy, an agent works on | `workspace` | the sandbox |
| **Cognitive resource** (ressource cognitive) | what an agent mobilises to think: a model reached through an access method | `resources` | agent |
| **Deterministic operation / cognitive operation** (opération déterministe / cognitive) | an operation needing no model (check, rule, script) / one needing a model call | activation `kind` | — |
| **Coordination** (coordination) | how agents' actions are made compatible: assignment, messages, shared state | — | — |
| **Stigmergy** (stigmergie) | coordination through traces left in a shared environment that orient later actions | HIVE `signals` | direct messaging |
| **Cognitive efficiency** (efficience cognitive) | the sought ratio between cognitive resources spent and verified value obtained; an ambition and an object of evaluation, **not** a demonstrated benefit | — | token saving |
| **Model** (modèle) | the language model that answers | — | provider; access method |
| **Provider** (fournisseur) | the party that serves models | — | protocol; client |
| **Access method** (moyen d'accès) | the general concept: any way of reaching a model (local or remote, free or paid, with or without authentication). **Currently supported:** subscription clients and API accesses (4 protocols) | `accesses` | provider |
| **Protocol** (protocole) | the wire format of an API access: `openai-completions`, `openai-responses`, `anthropic-messages`, `google-generative-ai` | `protocol` | provider; backend |
| **Client** (client) | a vendor tool run inside the sandbox (Claude Code, Codex) | `backend: claude/codex` | the extension |
| **Adapter** (adaptateur) | MYRMIND's code that talks to one kind of access | `adapters/` | client |
| **Sandbox / confinement** (bac à sable / confinement) | kernel-enforced isolation of processes MYRMIND starts (bubblewrap, Linux) | `adapters/sandbox.mjs` | a universal security guarantee |
| **Engine** (moteur) | the deterministic core: events, proofs, budget, journal, admissibility | `core/` | an orchestrator that decides for agents |
| **Mission** (mission) | one run of an organisation on an objective, with a budget and a journal | — | conversation |

Rules of use: say "organisation" for SOLO/DELEGATION/TEAM/HIVE; never use "mode" unqualified; "sandbox" stays valid for computer confinement; "hybrid" names two different things and is always qualified: *hybrid execution modality* or *hybrid session policy*.
