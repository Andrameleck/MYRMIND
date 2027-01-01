# Configuration

Everything you set is in the view, **Settings** (the gear), and kept in `~/.config/myrmind/` — never in a project, never
in Git:

| File | Contents |
|---|---|
| `config.json` | providers, models, permissions, instructions (mode 600) |
| `keys.env` | API keys, one `NAME=key` per line (mode 600); the configuration keeps only the **name** of the variable |
| `skills/` | your skills, one folder each |
| `profiles.json` | your agent profiles |

## Providers and models

A **provider** is an account or a server: `claude` or `codex` (a subscription, through its official client; give the account
folder, a login of MYRMIND's own), or `openai` (any server that speaks chat/completions: OpenAI, a compatible API, a local
server). A **model** belongs to a provider; each declared model becomes an access the agents can use. A key typed in the
form goes to `keys.env`; the configuration and the view only ever show its name. Four protocols are implemented for an API provider (`openai-completions`, `openai-responses`, `anthropic-messages`, `google-generative-ai`; the form of a provider offers the choice); an API call is text only, with no tool and no session resume. They are checked against stand-in servers, not against a real provider (see [capacites.md](capacites.md)).

**Claude** can be used two ways: through an API provider (`anthropic-messages`) with an Anthropic API key, or through the
official, unmodified Claude Code (`claude` provider, since 0.6.17). *Sign in* opens `claude auth login` in a terminal with
the provider's folder, and Claude Code alone reads, keeps and renews that sign-in
([#61](https://github.com/Andrameleck/MYRMIND/issues/61)). The client gets no tool (Managed). Needs Linux with bubblewrap.

**How a call is paid.** Before each call MYRMIND asks `claude auth status`. A `claude.ai` sign-in that names its plan is a
subscription and is used as it is. Anything else (API key, third-party provider, or a sign-in whose billing can not be told)
sends nothing unless the provider says `allowBilled` (*Allow billed use*), and is then said in the mission. The quota view
shows the access and how it is billed when it can be verified. An `ANTHROPIC_API_KEY` of the environment reaches the client
only if billed use is allowed and the folder has no sign-in of its own. Extra usage enabled on a Claude account can not be
seen from here. When a subscription's quota is used up, no access billed per use takes over.

### Conditions that apply

Anthropic's [legal page](https://code.claude.com/docs/en/legal-and-compliance) (read 2027-01-01), sections *Can customers
offer Claude Code in their products?* and *Authentication and credential use*, read together: Claude Code may run inside a
product, where each end user signs in to the unmodified binary with their own subscription. No individual approval is
asked for by these sections. Their conditions, and where MYRMIND stands:

| Condition | MYRMIND |
|---|---|
| The publisher agrees to the [Commercial Terms](https://www.anthropic.com/legal/commercial-terms) | **open**, the publisher's: the terms take effect on electronic consent or first access to the services, whichever is earlier; no individual agreement or form is asked for. Neither the page nor the terms say which act counts for a product that only runs Claude Code |
| The binary is not modified | met: run as installed, mounted read-only in MYRMIND's sandbox |
| No built-in authentication method is removed, disabled or restricted (claude.ai account, own API key, third-party provider) | sign-in offers every method; claude.ai and Console sign-ins and `ANTHROPIC_API_KEY` work (billed ones once allowed). **Gap**: `apiKeyHelper` (user settings are not loaded), Bedrock, Vertex and Foundry (their variables, credential files and hosts do not reach the sandbox), and the `ANTHROPIC_AUTH_TOKEN` and `CLAUDE_CODE_OAUTH_TOKEN` variables (MYRMIND passes no token) |
| No payment, resale or intermediation of usage; each user authenticates with their own credentials, billed to them | met |
| No collection, storage or intermediation of Claude.ai credentials or session tokens; sign-in through Anthropic's flow | met for calls and sign-in. **Open**: the recovery of loans left by versions up to 0.6.14 still reads that copy, and *Set aside an old Claude login copy* moves one; `lend` remains in the code, used by tests only |
| The Claude Code and Anthropic names are used in plain text only, never as part of the product or suggesting endorsement | met |

The same page says the advertised limits of Pro and Max assume ordinary, individual use: a large HIVE may use them fast.

## Discussion and work

In every mode, the orchestrator's model is asked first whether the message is work. A discussion (greeting, general question,
opinion, unclear request) is answered by it alone and kept in the conversation: no mission, agent, task or review; its usage
is recorded with the entry but not in the usage view. Anything to change, run, check or read in the project is a mission of
the chosen mode, at the cost of one call more. A question about what was just done is answered from what was recorded, and said not
checked again; asking to verify is work. A doubtful or failed answer is taken as work.

## Permissions

MYRMIND carries out every step (the model asks, the engine acts). What it may do without asking is the **permission profile** of the conversation (#149), enforced by the engine at the moment it writes or runs:

| Profile (stored) | Name shown | What the engine allows |
|---|---|---|
| `plan` | Plan | reading the named files and proposing; no write, no command |
| `confirm` | Ask for confirmation | each write and each command after your agreement; no answer within ten minutes is a refusal |
| `autonomous` | Autonomous in the project | writes within each task's limits and checks on a copy without network; asks for `.github`, `.vscode`, `.husky`, `.devcontainer`, `.envrc` |

A mission keeps as its ceiling the profile it started with; a resumption or a conversation made narrower only narrows it. A task's write set narrows it further, never widens it.

The texts come from `vscode/permission-levels.json`. Without a `profile` in the configuration, it is read from the former level: `auto` and `full` give `autonomous`; `project`, no level, or `myrmind.approval: always` give `confirm`.

The former level (`permissions`) and modality (`orchestrator.modality`, `myrmind.modality`, `modalities` of an access) are still read without error and kept, and no longer give a client any tool. A mission recorded in Hybrid or Native is taken up with the common tools; a task that needs a search or a shell says so and stays blocked.

## Instructions, minimal code, profiles

- **Instructions for the agents** (Settings): a text read by whoever organises the work; it never widens a right or a budget.
- **Minimal code**: gives every agent that writes code the Ponytail rules (`app/lean.md`): nothing that was not asked for.
- **Agent profiles**: the usual roles (`explorer`, `architect`, `builder`, `critic`, `verifier`, `integrator`) and yours;
  a profile of yours replaces a usual one with the same id and describes a post only.

## Your own skills

A skill is a folder with a `SKILL.md`. **Add a skill** copies the folder to `~/.config/myrmind/skills/`; yours replaces an
included one with the same name. Every agent of every mode sees the list and can read any skill with `skill:<name>`.

## Quotas

**Read the quotas** asks your Codex client for the usage of the 5-hour and weekly windows, with no model call.
An API is billed by use and has no gauge.

## Mission settings (VS Code settings, "MYRMIND")

`myrmind.budget` (weighted tokens, model calls, activations, simultaneous calls), `myrmind.routing`, `myrmind.modality`, `myrmind.approval` (whether the plan of a team or hive is shown before it runs: costly, always, never),
`myrmind.sessions`, `myrmind.cognition` (who decides the organisation: rules, adaptive, always), `myrmind.delegation`,
`myrmind.node`, `myrmind.root`, and `myrmind.accesses` to declare accesses by hand instead of using the
configuration. The earlier names `curia.*` (up to 0.4.0) and `curia.experimental.*` are still read; the folder `~/.config/curia/` is copied once to `~/.config/myrmind/` and left untouched.
