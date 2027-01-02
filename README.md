<p align="center"><img src="docs/logo.svg" width="128" alt="MYRMIND"></p>
<h1 align="center">MYRMIND</h1>
<p align="center"><i>Exploring when, how, and whether AI agents should work together.</i></p>

**MYRMIND is an open-source, provider-independent tool for orchestrating agents powered by large language models (LLMs).**
It is a VS Code extension that runs and compares four organisations of agents (Solo, Delegation, Team, Hive) on one deterministic
engine, using the models you declare: subscriptions, paid or free APIs, local servers. How agents are organised, how they communicate
and how resources are allocated are treated as variables to study, not as settled good practice. Improving *cognitive efficiency*
(the value produced for the resources spent) is a **research objective, not a demonstrated benefit**: the best organisation for a task
may be a single agent, or a deterministic procedure with no model call at all.

> **Status.** Experimental engineering project. No controlled benchmark has compared the modes in quality or cost, so no
> mode is known to be better than another. The published research is mixed ([science.md](docs/science.md)); the
> measurement protocol is in [benchmark.md](docs/benchmark.md).

The name comes from *myrmex* (ant) and *mind*. The visual identity follows the Hive mode, which is inspired by stigmergy.

<p align="center"><img src="docs/agent.svg" width="48" alt="agent at work"></p>

## Motivation

Increasing the number of AI agents does not necessarily improve the quality of their work. Collaboration introduces communication overhead, coordination failures and additional computational costs.

Recent research suggests that the effectiveness of multi-agent systems depends on task structure, model capabilities, communication mechanisms and organisational design.

MYRMIND provides a common environment for exploring these factors through different agent organisations, from individual problem-solving to hierarchical collaboration and stigmergy-inspired coordination.

The objective is to investigate which organisational structures provide the best trade-off between solution quality, reliability and computational resources for a given task.

## The four modes

You choose the mode under the message box. All four run on **one engine**: a deterministic core (events, proofs, budget,
journal) and four strategies that only decide who does what.

| | **Solo** | **Delegation** | **Team** | **Hive** |
|---|---|---|---|---|
| In short | one agent does the work | independent tasks run in parallel | members with posts, assigned and arbitrated | peers that each pick their own action from signals |
| Allocation | none | an orchestrator splits and picks models | an orchestrator assigns posts and files | no one hands out tasks: each agent chooses its own action; the engine only refuses what two agents cannot both hold |
| Communication | none | orchestrator ↔ agent | typed messages, threads with limits | indirect: traces left in a shared state |
| Independent check | a test, or you | the orchestrator | asked | a different agent (enforced) |

Hive has no queen and no permanent central orchestrator: coordination is indirect, through the shared state and its signals. The deterministic engine keeps its duties in every mode: it sets the admissibility rules, regulates resources (budget, concurrency), applies the deterministic mechanisms, and keeps the proofs and the journal. Within that frame each Hive agent selects its own action; this is not unlimited autonomy. The design intent of each mode, written on 14 December 2026 and partly superseded by the code: [docs/conception-modes.md](docs/conception-modes.md). The engine, its proofs and its journal:
[docs/architecture.md](docs/architecture.md).

## Installation

Install **MYRMIND** from the Extensions view, with [Node.js](https://nodejs.org) 22.13 or later on your machine (the
extension looks for it and never installs it). From the repository:

```bash
scripts/install-extension.sh      # packages and installs the extension, then reload VS Code
```

Then open the view, **Settings**, and declare a provider and a model (a subscription client signed in with a login of
MYRMIND's own, or an API). Claude works with an API key, or with your own subscription through the official Claude Code ([conditions](docs/configuration.md)). Details: [docs/installation.md](docs/installation.md), [docs/configuration.md](docs/configuration.md).

## Usage

Open a project folder, then click the **MYRMIND** icon or run "MYRMIND: Open". The first time, you are asked where the
memory of the project lives (in the project, or outside it); nothing is created before your answer. Write what should be
done, pick a mode, attach files if useful, and send. While a mission runs you can write to it (steering), pause it or stop
it; the details (agents, tasks, communications, knowledge, resources) are one click away, and every conversation is kept in
the history. Your decisions (accept, refuse, answer, reopen) are buttons on the tasks that wait for you.

The agents can follow [Matt Pocock's skills](https://github.com/mattpocock/skills) (MIT; 27 bundled, not affiliated), plus
yours ([configuration.md](docs/configuration.md#your-own-skills)).

## Documentation

| Document | Contents |
|---|---|
| [docs/historique/modes.md](docs/historique/modes.md) | **historical** description of the original implementation of the four modes (its diagrams predate the single engine) |
| [docs/architecture.md](docs/architecture.md) | layers, components, enforced or asked, memory files, tokens, permissions, limits |
| [docs/configuration.md](docs/configuration.md) | providers, models, orchestrator, reasoning levels, skills |
| [docs/installation.md](docs/installation.md) | Marketplace and repository install, accounts, historical identifiers |
| [docs/science.md](docs/science.md) | research for and against, links to MYRMIND's mechanisms, references |
| [docs/benchmark.md](docs/benchmark.md) | hypotheses, protocol, confounders, available results |
| [docs/user/faq.md](docs/user/faq.md), [docs/user/glossary.md](docs/user/glossary.md), [docs/user/limits.md](docs/user/limits.md) | questions, vocabulary, and what MYRMIND does not do or has not shown |
| [docs/science/](docs/science/README.md) | reference pages per component (CORE, SOLO, DELEGATION, TEAM, HIVE, Knowledge Engine, ADAPTIVE, BENCH), formalisms, sources, experiments |
| [CONTRIBUTING.md](CONTRIBUTING.md) | how to contribute: branches, tests, documentation, versions |
| [docs/roadmap.md](docs/roadmap.md) | **historical** list of unimplemented options, kept for reference |

## Repository layout

| Path | Contents |
|---|---|
| `core/` | the deterministic core: commands, events, proofs, budget, journal (SQLite, `node:sqlite`) |
| `strategies/` | Solo, Delegation, Team and Hive: policies only |
| `adapters/` | what runs the models: managed, native and hybrid modalities, backends (Codex, Claude, OpenAI-compatible) |
| `app/` | services: missions, storage and memory, configuration, keys, quotas, skills, profiles, conversations, attachments |
| `sim/` | the simulator |
| `vscode/` | the extension (view, consent, door to the engine) |
| `scripts/` | installation, packaging, tests |

## Known limits

- **Credentials (issue #61):** with the permission levels that let Codex use its own tools, the separation between a client's login and the tools it launches is **not established**; what happens in a real signed-in session has not been evaluated. Keep the default level unless you need those tools. Details and precautions: [SECURITY.md](SECURITY.md).
- No measured benefit, on quality or tokens.
- Native clients (Codex) work in a private copy of the project; what they changed is compared with the original and only what a task may write is kept.
- The API backend speaks four protocols (chat completions, OpenAI responses, Anthropic messages, Google generative AI); the key is read from the environment and sent in a header, never in an address.
- Claude Code reads and renews its own login, in a folder mounted in its sandbox; it gets no tool. MYRMIND never opens that file.
- A Codex subscription's login stays in a directory MYRMIND manages and is copied into the private home of the client while it runs, inside the sandbox. Experiments with a stand-in client (not the real clients) showed that, in the current architecture, a tool running in that sandbox could reach it by several routes (file, environment, process information, the allowed destination); a prototype separation closed the routes it tested but is not part of MYRMIND. How the real clients behave is not yet evaluated ([#61](https://github.com/Andrameleck/MYRMIND/issues/61)). No guarantee of isolation is claimed. API keys stay outside the repository and the project (`~/.config/myrmind/keys.env`).
- Confinement of the clients needs Linux and bubblewrap; elsewhere the clients do not start. Remaining operational limits are tracked in [#18](https://github.com/Andrameleck/MYRMIND/issues/18) and [#61](https://github.com/Andrameleck/MYRMIND/issues/61).
- The view has been exercised against a stand-in for VS Code and two real runs of the adapter; it is young.

## Licence

Copyright (C) 2026 Andrameleck. MYRMIND is free software under the **GNU AGPL v3**: see [LICENSE](LICENSE). If you modify it
and make it available to users, including over a network, you must give them the modified source under the same licence.

Third-party components: [Matt Pocock's skills](https://github.com/mattpocock/skills)
(MIT); the Share Tech Mono and Source Serif 4 fonts under the SIL OFL (`vscode/media/fonts/OFL.txt`).
