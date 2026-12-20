<p align="center"><img src="docs/logo.svg" width="128" alt="MYRMIND"></p>
<h1 align="center">MYRMIND</h1>
<p align="center"><i>Exploring how AI agents work better together.</i></p>

MYRMIND is an open-source **multi-agent orchestration extension** for VS Code. It runs and compares four
organisations of AI agents (Solo, Delegation, Team, Hive) built from the models you declare: subscriptions, paid or free
APIs, local servers. The organisation of the agents, their communication and the allocation of resources are treated as
variables to study, not as settled good practice.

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
| In short | one agent does the work | independent tasks run in parallel | members with posts, assigned and arbitrated | peers that organise themselves by signals |
| Allocation | none | an orchestrator splits and picks models | an orchestrator assigns posts and files | the core hands out ready tasks |
| Communication | none | orchestrator ↔ agent | typed messages, threads with limits | traces in a shared state |
| Independent check | a test, or you | the orchestrator | asked | a different agent (enforced) |

The rules of each mode: [docs/conception-modes.md](docs/conception-modes.md). The engine, its proofs and its journal:
[docs/architecture.md](docs/architecture.md).

## Installation

Install **MYRMIND** from the Extensions view, with [Node.js](https://nodejs.org) 22.13 or later on your machine (the
extension looks for it and never installs it). From the repository:

```bash
scripts/install-extension.sh      # packages and installs the extension, then reload VS Code
```

Then open the view, **Settings**, and declare a provider and a model (a subscription client signed in with a login of
MYRMIND's own, or an API). Details: [docs/installation.md](docs/installation.md), [docs/configuration.md](docs/configuration.md).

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
| [docs/modes.md](docs/historique/modes.md) | the four modes: objective, operation, code or prompt status of each rule, five diagrams |
| [docs/architecture.md](docs/architecture.md) | layers, components, enforced or asked, memory files, tokens, permissions, limits |
| [docs/configuration.md](docs/configuration.md) | providers, models, orchestrator, reasoning levels, skills |
| [docs/installation.md](docs/installation.md) | Marketplace and repository install, accounts, historical identifiers |
| [docs/science.md](docs/science.md) | research for and against, links to MYRMIND's mechanisms, references |
| [docs/benchmark.md](docs/benchmark.md) | hypotheses, protocol, confounders, available results |
| [docs/roadmap.md](docs/roadmap.md) | proposed changes, not implemented |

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

- No measured benefit, on quality or tokens.
- Native clients (Codex, Claude) work in a private copy of the project; what they changed is compared with the original and only what a task may write is kept.
- The API backend speaks four protocols (chat completions, OpenAI responses, Anthropic messages, Google generative AI); the key is read from the environment and sent in a header, never in an address.
- Credentials of subscriptions are never extracted or copied; API keys stay outside the repository and the project (`~/.config/myrmind/keys.env`).
- The view has been exercised against a stand-in for VS Code and two real runs of the adapter; it is young.

## Licence

Copyright (C) 2026 Andrameleck. MYRMIND is free software under the **GNU AGPL v3**: see [LICENSE](LICENSE). If you modify it
and make it available to users, including over a network, you must give them the modified source under the same licence.

Third-party components: [Matt Pocock's skills](https://github.com/mattpocock/skills)
(MIT); the Share Tech Mono and Source Serif 4 fonts under the SIL OFL (`vscode/media/fonts/OFL.txt`).
