# Glossary

Short definitions of the words used in the interface and in the documentation. Where a word has a technical meaning in the code, the reference page is given.

| Term | Meaning |
|---|---|
| **Mission** | One objective you give, with its criteria and budget, run to an end (a status) or left open. |
| **Organisation** (mode) | How agents are arranged for a mission: **SOLO**, **DELEGATION**, **TEAM**, **HIVE**. The engine and its rules are the same; the organisation decides who does what. |
| **SOLO** | One agent, activated as often as the evidence and budget allow, with the engine's checks. [solo](../science/solo.md) |
| **DELEGATION** | A parent agent that hands independent tasks to at most four sub-agents. [delegation](../science/delegation.md) |
| **TEAM** | An orchestrator and members with posts, mandates and competences. [team](../science/team.md) |
| **HIVE** | Peer agents that react to signals left on tasks; no agent assigns work to another, and a common engine applies rules and sizes the population. [hive](../science/hive.md) |
| **CORE** | The deterministic engine shared by all organisations: journal, state, tasks, budget, permissions, checks. [core](../science/core.md) |
| **Agent** | An identity with a state (awake, dormant), a profile and a history. It is **not** a single model call. |
| **Activation** | One turn of an agent, or of the engine, on an action: a model call **or** a deterministic step (a check, a script). |
| **Profile** | An agent's thresholds, weights or competences (for example *builder*, *verifier*). Not a fixed job. |
| **Role** | An agent's status in the organisation (orchestrator, worker, member, peer). |
| **Model / resource** | What an activation uses to think: a subscription client, an API, a local server. Chosen by the router, not by the profile. |
| **Router** | The part of CORE that chooses an eligible resource for an activation. |
| **Adapter, backend** | The code that talks to a provider or client. |
| **Modality** | How a client works: *managed* (the model answers, MYRMIND applies changes), *hybrid* (the client reads, MYRMIND writes), *native* (the client works with its own tools in a private copy). |
| **Permission level** | Which modalities you allow: *Managed access* (default), *Hybrid access allowed*, *Native access allowed* (0.6.1; 0.6.0 used *Project only*, *Approve for me*, *Full access*). See [SECURITY.md](../../SECURITY.md). |
| **Task** | A unit of work with dependencies, the files it may write (its *write set*) and criteria. |
| **Lease** | The exclusive right of an agent to work on a task for a time. |
| **Mandate** | The limits given to a sub-agent or member: its task or scope, rights and prohibitions. |
| **Journal** | The ordered record of everything that happened; the state is derived from it, and a mission can be replayed. |
| **Check** | A command the engine runs, without a model, on a copy of the project. |
| **Proof level** | Whose check stood behind an acceptance: `internal-check` (the author's own), `independent-check` (chosen by the person), `user`. It does not say the requirements are met. |
| **Budget** | Limits on tokens, activations, concurrency. Tokens are **weighted** (input 1, cache read 0.1, cache write 1, output 5): an accounting unit, not a price. |
| **Claim, evidence** | A recorded assertion and what supports it. Knowledge Engine. [knowledge-engine](../science/knowledge-engine.md) |
| **Recorded vs validated** | A claim is *recorded* when stored; *validated* only when a review by a qualified method exists. Validated does not mean true. |
| **Signal** | In HIVE, a trace left on a task (opportunity, error, uncertainty…) that fades with time. |
| **Receptivity, threshold** | In HIVE, how open an agent is to a need; a threshold is the stimulus at which it is open half the time. |
| **Epoch** | In HIVE, the unit of evaluation (finished activations plus a 30-second bucket); not a strict timer. |
| **Patience / suspension** | HIVE leaves a mission **open** (resumable) when no agent acts for too long; structural blocks end it instead. |
| **ADAPTIVE** | Mechanisms (mostly instrumentation) for studying and one day improving cognitive efficiency; each is `off`, `observe` or `on`. Do not confuse with the settings `routing: adaptive` or `cognition: adaptive`. [adaptive](../science/adaptive.md) |
| **Cognitive efficiency** | Value produced relative to resources spent. A research objective, not a demonstrated benefit. |
| **MYRMIND-BENCH** | A separate repository of experiments; not part of the distributed extension. [bench](../science/bench.md) |
