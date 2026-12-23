# Related projects

> **MYRMIND is an open-source, provider-independent tool for orchestrating agents powered by large language models (LLMs).** *Exploring when, how, and whether AI agents should work together.*

**Status of this page: a first descriptive map, not an in-depth analysis of the projects' mechanisms.** Nothing here was reproduced, installed or run.

This page helps a reader see **why MYRMIND exists, what it explores, and how it sits among existing work**. It is **not a ranking** and does not try to show that MYRMIND is original or better: several of its ideas are shared with the projects below, and none of them has been compared with MYRMIND experimentally.

## 0. Method and its limits
- Read on **23 December 2026** from each project's own pages (repository README, documentation site, the paper where one is listed). Pages carry no dates and the "Releases" sections were empty in the copies read, and releases exist when queried through the API (§1): the reading is **not tied to a version**, only to a date; a statement may be out of date.
- The pages were read through an automatic fetcher. For long pages only the first ~40,000 characters came verbatim and the rest as a **model summary**; passages known to be summaries are marked *(summary)*. Numbers from papers are the **authors' own claims** and some come from summaries: they must be checked against the papers before being quoted elsewhere.
- *Offered* means: described by the documentation as a mechanism that exists. *Announced* means: stated as a goal or product claim. The two are kept apart.
- Not read: Ruflo's architecture section of the user guide and its ADRs; the durable-execution page of LangGraph; the memory, tools and environment pages of CAMEL; the Magentic-One, teams and human-in-the-loop pages of AutoGen; the AFlow paper.

### Evidence categories used on this page
Each statement belongs to one of: **(R)** passage read directly in the fetched page text; **(D)** the project's own description of itself (README, documentation), possibly read only as a model summary; **(S)** automatic or model summary of a long page, not a direct reading; **(I)** my interpretation; **(H)** a comparison hypothesis. Unless a statement is marked, the section lines of §2 are **(D)**, partly **(S)**, and the comparisons of §3 are **(I)/(H)**. An **absence** ("no budget cap found") means only *not found in the pages read*: it must **not** be read as the feature not existing.

## 1. Source register
Repository data below were queried through the GitHub API on **23 December 2026**, after the pages were read. The commit and release are therefore those of the **query date**, not necessarily of the copy the fetcher read.

| Project | Official repository (commit at query, date) | Latest release at query | Licence (GitHub) | Documentation / publication | Nature of what was consulted |
|---|---|---|---|---|---|
| Ruflo | [ruvnet/ruflo](https://github.com/ruvnet/ruflo) `497369c`, 22 Dec 2026 | v3.88.1 (22 Dec 2026) | MIT | repository README, status page and user guide | README and guide pages via fetcher (D, part S); no code read |
| AutoGen | [microsoft/autogen](https://github.com/microsoft/autogen) `8390985`, 12 Nov 2026, **archived** | python-v0.7.5 (30 Sep 2025) | repo reported CC-BY-4.0 (documentation); code under a separate MIT licence file | [AgentChat guide](https://microsoft.github.io/autogen/stable/user-guide/agentchat-user-guide/selector-group-chat.html), [termination](https://microsoft.github.io/autogen/stable/user-guide/agentchat-user-guide/tutorial/termination.html); paper [arXiv:2308.08155](https://arxiv.org/abs/2308.08155) | documentation pages (D, part S); paper figures from summaries (S) |
| CrewAI | [crewAIInc/crewAI](https://github.com/crewAIInc/crewAI) `97ad500`, 23 Dec 2026 | 1.15.54 (19 Dec 2026) | MIT | [processes](https://docs.crewai.com/en/concepts/processes), [memory](https://docs.crewai.com/en/concepts/memory) | documentation pages (D, part S); no paper |
| LangGraph | [langchain-ai/langgraph](https://github.com/langchain-ai/langgraph) `2d0dc8c`, 22 Dec 2026 | 1.3.6 (22 Dec 2026) | MIT | [persistence / checkpointing](https://docs.langchain.com/oss/python/langgraph/persistence) | documentation pages (D, part S); durable-execution page **not read** |
| CAMEL | [camel-ai/camel](https://github.com/camel-ai/camel) `7e3ff3b`, 21 Dec 2026 | v0.2.90 (22 Mar 2026) | Apache-2.0 | [documentation](https://docs.camel-ai.org/), [Workforce](https://docs.camel-ai.org/key_modules/workforce); paper [arXiv:2303.17760](https://arxiv.org/abs/2303.17760) | documentation pages (D, part S); paper figures from summaries (S) |
| MetaGPT | [FoundationAgents/MetaGPT](https://github.com/FoundationAgents/MetaGPT) `11cdf46`, 21 Jan 2026 | v0.8.1 (22 Apr 2024) | MIT | [documentation](https://docs.deepwisdom.ai/main/en/guide/get_started/introduction.html); paper [arXiv:2308.00352](https://arxiv.org/abs/2308.00352) | documentation pages (D, part S); paper figures from summaries (S) |

The links were checked to **resolve** (HTTP 200, 23 December 2026). That proves the page exists, **not** that it says what §2 attributes to it: the section links below point to where the topic is documented and the exact passage of each important statement remains to be re-read directly (§7).

## 1b. Summary table

| Project | Kind, as it describes itself | Status at reading | Licence |
|---|---|---|---|
| **Ruflo** (ruvnet/ruflo, formerly Claude Flow) | "an agent meta-harness for Claude Code and Codex": adds agents, hooks, memory and an MCP server around existing clients | active | MIT (badge; LICENSE file not read) |
| **AutoGen** (microsoft/autogen) | framework for multi-agent applications; layers Core (event-driven actors), AgentChat, Extensions | **archived 20 Nov 2026**; successor named: Microsoft Agent Framework | docs CC-BY-4.0, code MIT |
| **CrewAI** (crewAIInc/crewAI) | Python framework: *Crews* (role-based autonomous agents) and *Flows* (event-driven control) | active | MIT |
| **LangGraph** (langchain-ai/langgraph) | "low-level orchestration framework and runtime for long-running, stateful agents": a graph of nodes over a shared state | active | MIT |
| **CAMEL** (camel-ai/camel) | open-source community "finding the scaling laws of agents"; role-playing societies, Workforce, data generation, simulation | active | Apache-2.0 |
| **MetaGPT** (FoundationAgents/MetaGPT) | roles following standardised operating procedures (SOPs) to produce software ("Code = SOP(Team)") | last push early 2026 | MIT |

Other projects exist (OpenAI Agents SDK, Microsoft Agent Framework, Semantic Kernel, smolagents, Claude Agent SDK…): **not read**.

## 2. What each offers, and what it only announces

### Ruflo
*Offered (per its own status page, auto-generated counts):* an MCP server, CLI commands, hooks (pre/post edit, command, task, session), agent definitions and roles, swarm topologies (hierarchical, mesh, ring, star, hybrid, adaptive), consensus modes (Byzantine, Raft, gossip, quorum), memory (SQLite via WASM, vector search, optional PostgreSQL), opt-in encryption at rest, signed-witness verification of installed files, a federation budget "circuit breaker" (phase 1), permission levels in a console, provider commands.
*Announced or pending (its own lists):* several federation phases and cost-tracker integration are "deferred"; some environment variables are "planned, not implemented"; "self-learning", smart routing, automatic failover, and savings claims are stated without a method in the pages read. **Counts of agents and hooks differ between its pages.** Its guide states that live execution against the provider "has not been exercised in this release" for managed agents and that "provider completion is not correctness".
*Quantitative claims (authors', evidence mostly not read):* memory-search speed-ups, a router accuracy figure, start-up and memory comparisons with other frameworks.
The word *stigmergy* was not found in the pages read.

### AutoGen
*Offered:* conversable agents; `SelectorGroupChat` (a model, or a user function, picks the next speaker), round-robin chat, `Swarm` with handoffs as tool calls; eleven combinable **termination conditions** including token-usage and timeout; memory protocol with several backends; Docker and local **code executors** (the local one "runs code on your local system. Use it with caution"); gRPC distributed runtime in extensions; no monetary budget API found.
*Paper (2023):* "conversation programming"; experiments on maths (MATH), retrieval QA, ALFWorld, a supply-chain coding task, group chat and chess; the authors list limits (cost-effective configurations, debugging, cascading failures, risks of code execution). Figures come from summaries.
*Status:* the repository states that it is archived, advises against production use and points to its successor.

### CrewAI
*Offered:* agents with role, goal and backstory; tasks with expected output, guardrails (function or model-judged, retried up to a limit) and optional human input; two processes, **sequential** and **hierarchical** (a manager agent allocates and reviews); flows with start/listen/router decorators and persisted state; unified memory with scoring by similarity, recency and importance and LLM-assisted consolidation; telemetry (anonymous, opt-out); rate and iteration limits; a guard that stops a task after five identical tool calls. No budget cap found; code execution deprecated in favour of external sandboxes. Delegation is off by default.
*Announced:* "production-ready", "highly scalable", "over 100,000 developers certified" (no method).

### LangGraph
*Offered:* state graph with nodes, edges, conditional edges and reducers; **checkpointing** with in-memory, SQLite and PostgreSQL savers keyed by a thread id; `interrupt()` for human-in-the-loop with resume values; subgraphs with three persistence modes; streaming; short-term (checkpoint) and long-term (store) memory; multi-agent patterns (subagents, handoffs, router) described on a LangChain page. No cost, budget or sandbox mechanism found; the docs warn about re-execution of a node after an interrupt and unbounded checkpoint growth.
*Not read:* the durable-execution page.

### CAMEL
*Offered:* **role-playing** with inception prompts (task specifier, assistant and user agents, optional critic) and rules against role flipping; a **Workforce** (task decomposition, coordinator, workers, retry/replan/decompose on failure, parallel tasks); tools; data-generation pipelines; simulation modules.
*Paper (NeurIPS 2023):* conversations between two model agents, evaluation by humans and by a model judge on 100-task sets, fine-tuning experiments; the authors state that autonomous cooperation suffers from conversation deviation, role flipping and termination problems. *Announced:* "millions of agents" (no evidence in the pages read).

### MetaGPT
*Offered:* five roles (product manager, architect, project manager, engineer, QA), a fixed **SOP pipeline** passing structured documents, a **shared message pool** with role-based subscription, an **executable-feedback** loop (tests, at most three retries), cost reporting in the paper. No budget cap found in the pages read.
*Paper (ICLR 2024):* reports pass@1 on HumanEval and MBPP and a self-built software benchmark against other agent systems (authors' figures); limits: UI/front-end tasks, interrupting a running agent, projects executed independently.

## 3. Concepts in common, differences, complements
This table is **interpretation (I) and comparison hypothesis (H)**, descriptive, not a ranking. Dimensions **not yet compared** for lack of direct reading: choice of models per task, extensibility and plug-in mechanisms, resource management beyond budgets. A cell saying a feature is absent means *not found in the pages read*.

| Concept | Where it appears | In MYRMIND | Comment |
|---|---|---|---|
| Roles and posts | CrewAI, MetaGPT, CAMEL, Ruflo | TEAM posts with mandates and competences | shared idea; MYRMIND's posts are generated from needs and bounded by a write-set mandate; no claim they work better |
| Hierarchical manager | CrewAI hierarchical, Ruflo queen, CAMEL Workforce | DELEGATION orchestrator, TEAM orchestrator | MYRMIND adds a **cost/benefit rule** for doing a task directly; unvalidated |
| Peer swarm without coordinator | Ruflo uses "swarm" for several topologies; AutoGen Swarm = handoffs | HIVE (signals, thresholds, population regulation) | the words overlap, the mechanisms differ: MYRMIND's HIVE has no handoff and no assignment; stigmergy was not found in the other projects' pages |
| Conversation as control flow | AutoGen, CAMEL | none (messages are short, typed, bounded) | a design choice against open dialogue; its effect is untested |
| Explicit graph / state machine | LangGraph, CrewAI Flows | the **engine** is a state machine over an event journal; organisations are policies over it | complementary: a LangGraph graph could in principle be a "worker" |
| Durable state and resume | LangGraph checkpoints, CrewAI persistence | event journal and replay, idempotent commands | different mechanisms (checkpoint of state vs journal of commands) |
| Human in the loop | all | the person accepts or refuses; `human` stop kind | common |
| Termination conditions | AutoGen conditions | stop kinds, budget, patience, suspension | MYRMIND stops are explicit and journaled |
| Budget and cost | AutoGen token-usage termination; Ruflo budgets (partial); CrewAI rate limits | weighted-token budget with reservation and admission | an accounting unit, not a price |
| Memory / knowledge | CrewAI memory, AutoGen memory, Ruflo vector memory | claims with evidence and derived status | MYRMIND stores *assertions with proof levels*; retrieval is lexical and rule-based, with no semantic or vector search |
| Verification by execution | MetaGPT executable feedback, AutoGen code executors | engine-run checks, proof levels, independent check | shared direction |
| Provider independence | most frameworks support several providers | adapters for CLI clients and APIs | not unique |

**What MYRMIND chooses to do, as design choices rather than advantages:** one deterministic engine under four organisations so that the organisation is a variable; every effect journaled and replayable; permissions and budget enforced outside the model; a standing separation between *recorded* and *validated* knowledge; documented negative results.
**What others offer that MYRMIND does not:** a large tool and plugin ecosystem, hosted tracing and deployment platforms, graph-level checkpoint branching, distributed runtimes, multimodal features, learned memory scoring. MYRMIND is a VS Code extension with a local engine; it does not aim at those.

## 4. Limits of any comparison
Different goals (applications vs a research tool), different levels (a library vs an orchestrator of existing clients), unequal documentation, mixed evidence (README claims vs measured results), and no common benchmark. Published benchmarks use different models and tasks; their numbers cannot be set side by side with MYRMIND's trials (one run per cell, see [experiments.md](experiments.md)).

## 5. Possible experimental references (none run)
- *A role-based sequential workflow* (CrewAI or MetaGPT style) against TEAM on the same scenario and model, to compare organisations built on a different execution base. Requires an adapter and a fixed budget accounting.
- *A conversation-programming baseline* (AutoGen group chat) against DELEGATION, same objective, same model.
- *A single graph-defined pipeline* (LangGraph) as a deterministic baseline against SOLO with the engine check.
Each would need agreed measures, repeated runs and independent evaluation (see the BENCH reference page); a result would describe those configurations only. None is planned without a decision of the maintainer.

## 6. Verification still to do
- Re-read directly (not through summaries), with a link to the exact section, each statement of §2 that §3 relies on.
Read in full the papers cited (summaries were used), the licences' texts, the Ruflo architecture and security sections, the LangGraph durable-execution page, the CAMEL memory and tools pages; record versions or commits when a comparison is actually run.

## 7. Remaining gap
Per-statement section links are **not yet provided**: only entry pages are linked in §1. They are to be added when each statement is re-read directly; until then no statement of §2 should be quoted as verified.
