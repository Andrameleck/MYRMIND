# MYRMIND

*Exploring how AI agents work better together.*

An experimental multi-agent framework inside VS Code, to run, observe and compare different organisations of AI agents
built from the models you connect (subscriptions, API keys or local servers).

## Why?

More agents or stronger models do not necessarily give better results. MYRMIND treats the organisation of agents as a
variable to study. Research on multi-agent systems is promising but mixed ([evidence for and against](https://github.com/Andrameleck/MYRMIND/blob/main/docs/science.md)),
and MYRMIND's organisations have not been benchmarked yet.

**Alpha. Linux, macOS and Windows (macOS and Windows support is new).**

The engine is [dsh (DeepSeek Harness)](https://github.com/deepseek-ai/deepseek-harness), an open-source agent runtime (MIT). You install dsh; MYRMIND adds the mode policies, the forum and this interface. Its Install/Update buttons run visible commands after you click them. It does not require DeepSeek models.

## Getting started

1. Install [Node.js](https://nodejs.org) 20 or later, then dsh, the engine MYRMIND runs on: `npm install -g @deepseek-ai/dsh@0.2.2-rc.5`
2. Install this extension and open the MYRMIND view. It checks both (at each launch, with an **Install** or **Update** button if needed), shows the models you can already use (local servers, API keys, subscriptions), and you click **Start**.
3. Add other providers in ⚙ Settings: for an API, just paste your key. It stays on your computer, in a file only you can read.

No provider is required: use an API (Gemini, Mistral, OpenAI…), a local server (Ollama, LM Studio…) or a [Claude Code](https://code.claude.com/docs/en/setup) or [Codex](https://github.com/openai/codex) subscription. The connector of a subscription is only downloaded if you add it.

## Four organisations

Chosen under the message box:

- **Solo**: the orchestrator works alone.
- **Delegation**: independent tasks, in parallel.
- **Team**: members with roles, led by the orchestrator, that talk directly and share a spec and tickets.
- **Hive**: coordination inspired by stigmergy: a swarm of small agents chooses needs in a shared environment; each delivery raises its check, each defect its repair.

Hive is the current default setting; none has been shown to perform better than the others.

## What you see

Agents talk in the chat, with the command each one is running under its message; the orchestrator's messages are blue. File paths are clickable. You can write while they work. In Hive mode, the orchestrator is instructed to ask for plan approval. While it supervises, a usage notification for instrumented Claude/Codex agents can ask whether to continue or wrap up; this is not a hard token cap.

## Send documents and images

Attach files with 📎, paste them, or drop them on the message box while holding Shift (20 MB per file). They are copied to `scratch/attachments/` of the memory you authorised for the project (`.myrmind/` or outside), never committed by default, so that every agent can open them by path. A Claude orchestrator sees images and PDF files directly, a Codex one sees images. Office files are archives: the agents extract their text with a command, within your permissions.

## You decide which models work

In ⚙ Settings, tick the models the agents may use, for example only the free ones. The orchestrator's own model is your choice, in the chat.

## When a quota runs out

Quotas are read again every few minutes while the view is open. When a subscription runs out during a task, a Claude or Codex orchestrator is relayed by another subscription, and an agent's task is handed to a similar agent of another provider, free or paid: the conversation says so. Agents reached through an API are not watched.

## You decide what the agents may do

A selector under the message box applies to the orchestrator and every agent: **Project only** (default: project access, with extra writable folders after a dialog), **Approve for me** (automatic approval handling) or **Full access** (sandbox/approval bypass, after confirmation). Enforcement depends on the client; file ownership does not prevent concurrent overwrites.

## Agent skills

The agents use [Matt Pocock's skills](https://github.com/mattpocock/skills) (MIT licence): test-driven development, bug diagnosis, code review, design and more. They come with the extension; skills of yours with the same name are kept. You can add your own from ⚙ Settings (a folder with a `SKILL.md` file), which also shows how many the agents have.

## It asks before it guesses

Before a substantial task with open decisions, the orchestrator is instructed to ask a few questions in a form: pick among the choices (the recommended one is preselected) or write your own answer. During the work, agents ask the orchestrator in the chat, where you can read the exchange.

## What the extension writes

Its engine in the extension's storage folder, dsh profiles in `~/.dsh`, agent skills in `~/.agents/skills`, and, for each subscription account, skills and a forum server in that account's configuration folder.

Source and documentation: <https://github.com/Andrameleck/MYRMIND> — AGPL-3.0.
