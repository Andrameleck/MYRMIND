<p align="center"><img src="docs/logo.svg" width="128" alt="MYRMIND"></p>
<h1 align="center">MYRMIND</h1>
<p align="center"><i>Exploring how AI agents work better together.</i></p>

MYRMIND is an open-source, experimental **multi-agent orchestration framework** for VS Code. It runs and compares four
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

You choose the mode under the message box. **Hive is the default setting**, which says nothing about its performance.

| | **Solo** | **Delegation** | **Team** | **Hive** |
|---|---|---|---|---|
| In short | one agent does the work | independent tasks run in parallel | members with roles talk on a forum | agents pull tasks from a shared graph and check each other |
| Allocation | none | orchestrator splits and picks models | orchestrator assigns roles and files | server hands out ready tasks by model tier |
| Communication | none | orchestrator ↔ agent | direct forum messages | traces in a shared state, short talks |
| Shared memory | none | none | thread, spec, tickets, lessons | state, traces, spec, tickets, lessons |
| Independent check | none | orchestrator (asked) | asked | different declared agent name (enforced) |

How each mode works, with diagrams and the source line of each rule: [docs/modes.md](docs/modes.md). Which rules the code
enforces and which it only asks of the models: [docs/architecture.md](docs/architecture.md#enforced-or-asked).

## MYRMIND and dsh

MYRMIND is a layer on [dsh (DeepSeek Harness)](https://github.com/deepseek-ai/deepseek-harness), an MIT-licensed agent
runtime that runs models, edits files, sandboxes commands, launches sub-agents and offers agent teams. dsh does not need
MYRMIND; if you are happy to configure dsh and need none of the following, use dsh directly.

| MYRMIND adds | Status |
|---|---|
| Choice of organisation per mission | code (four modes) |
| Model chosen per task from declared profiles | prompt for Delegation and Team, code for Hive tiers |
| Typed messages, debate limits, mixed-provider rule | code (forum server) |
| Spec, tickets and lessons handed from one team to the next | code writes the files, prompt asks agents to use them |
| A different declared agent name checks every delivery | code, Hive only |
| Tokens per agent and subscription quotas in VS Code | code |
| Setup as a VS Code extension | code |

## Installation

Marketplace: install [Node.js](https://nodejs.org) ≥ 20 and dsh (`npm install -g @deepseek-ai/dsh@0.2.2-rc.5`), then
install **MYRMIND** from the Extensions view. From the repository:

```bash
node lib/starter.js               # empty configuration: add providers in the ⚙ tab
npm install
scripts/setup-profile.sh          # dsh profiles and runtimes
scripts/install-agent-tools.sh    # skills and forum server, per account
scripts/install-extension.sh      # packages and installs the extension, then reload VS Code
```

Details and requirements: [docs/installation.md](docs/installation.md). Providers and models:
[docs/configuration.md](docs/configuration.md).

## Usage

Open a project folder, then click the **MYRMIND** icon or run "MYRMIND: Open". Tabs: **Chat** (orchestrator and agents),
**Team** (agents, tokens, quotas), **⚙** (policy, providers, models, skills). Conversations are kept in a history and
can be resumed; a resumed conversation gets its messages back, not its agents. You can write while agents work: the
comment is read before the orchestrator's next step, and a comment sent after the last step is lost. From the command
line, run `scripts/dsh.sh` in your project.

Before a substantial task with open decisions, the orchestrator is instructed to ask up to five numbered questions with a
recommended answer; in Hive and Team mode it is also instructed to show its plan or team for approval. These are
instructions, not code ([architecture.md](docs/architecture.md#enforced-or-asked)).

The agents follow [Matt Pocock's skills](https://github.com/mattpocock/skills) (MIT; 27 bundled, not affiliated), plus yours
([configuration.md](docs/configuration.md#your-own-skills)).

## Documentation

| Document | Contents |
|---|---|
| [docs/modes.md](docs/modes.md) | the four modes: objective, operation, code or prompt status of each rule, five diagrams |
| [docs/architecture.md](docs/architecture.md) | layers, components, enforced or asked, memory files, tokens, permissions, limits |
| [docs/configuration.md](docs/configuration.md) | providers, models, orchestrator, reasoning levels, skills |
| [docs/installation.md](docs/installation.md) | Marketplace and repository install, accounts, historical identifiers |
| [docs/science.md](docs/science.md) | research for and against, links to MYRMIND's mechanisms, references |
| [docs/benchmark.md](docs/benchmark.md) | hypotheses, protocol, confounders, available results |
| [docs/roadmap.md](docs/roadmap.md) | proposed changes, not implemented |

## Repository layout

| Path | Contents |
|---|---|
| `config/providers.json` | single source: providers, models, orchestrator (local, not in git) |
| `lib/` | configuration generation, presets, quotas, health, keys, skills |
| `dsh/` | orchestrator policies and dsh patches (some files generated) |
| `forum/` | forum MCP server (`server.mjs`), Hive (`hive.mjs`), roles, styles, tones |
| `plugins/` | orchestrator adapter, token metering, mid-turn comments, test model |
| `vscode/` | the extension (interface, session, first-launch setup) |
| `scripts/` | installation, launch, packaging, tests |

## Known limits

- No measured benefit, on quality or tokens.
- Much of the organisation is prompt, not code ([architecture.md](docs/architecture.md#enforced-or-asked)).
- Agents share one working folder; file ownership is checked when a team is created, not when files are written.
- Only Solo has an automated test (one mission against a fake model, on three systems); Delegation, Team and Hive are not covered.
- A subscription orchestrator resends its whole history at every step (no token streaming, no images).
- Tested on Linux; macOS and Windows support is recent.
- Credentials of subscriptions are never extracted or copied; API keys stay outside the repository (`~/.config/curia/keys.env`).

## Licence

Copyright (C) 2026 Andrameleck. MYRMIND is free software under the **GNU AGPL v3**: see [LICENSE](LICENSE). If you modify it
and make it available to users, including over a network, you must give them the modified source under the same licence.

Third-party components: [dsh](https://www.npmjs.com/package/@deepseek-ai/dsh) (MIT); [Matt Pocock's skills](https://github.com/mattpocock/skills)
(MIT); the Share Tech Mono and Source Serif 4 fonts under the SIL OFL (`vscode/media/fonts/OFL.txt`).
