# MYRMIND

*Exploring how AI agents work better together.*

A multi-agent extension for VS Code: four organisations of AI agents (Solo, Delegation, Team, Hive) on one engine, built
from the models you connect (subscriptions, API keys or local servers), with proofs, a journal and a memory of your project.

**Alpha. Linux, macOS and Windows (macOS and Windows support is new).** No organisation has been shown to perform better
than another ([evidence for and against](https://github.com/Andrameleck/MYRMIND/blob/main/docs/science.md)).

## Getting started

1. Install [Node.js](https://nodejs.org) 22.13 or later (the extension looks for it; it never installs it).
2. Install this extension, open the MYRMIND view and go to **Settings** (the gear): add a provider (a Codex client
   signed in with a login of MYRMIND's own, or an API: paste the key, it stays on your computer in a file only you can read)
   and a model.

**Claude** works with an Anthropic API key (billed per use) or with your own subscription through the official Claude
Code, where you sign in yourself and which alone keeps the login: usage counts against your own plan
([conditions](https://github.com/Andrameleck/MYRMIND/blob/dev/docs/configuration.md)).
3. Open a project, write what should be done, pick a mode and send. The first time, you are asked where the memory of the
   project lives (in the project, or outside it): nothing is created before your answer.

## Four organisations

- **Solo**: one agent decides and does; you validate, or a test does.
- **Delegation**: an orchestrator does small things itself and hands over independent work.
- **Team**: members with posts, assigned and arbitrated by the orchestrator.
- **Hive**: peers that perceive, choose and organise themselves through signals.

## Available, experimental, not there

The whole extension is an alpha: "available" means implemented and checked by automatic tests with stand-ins, not shown to
help. Details: [capability matrix](https://github.com/Andrameleck/MYRMIND/blob/main/docs/capacites.md) and
[limits](https://github.com/Andrameleck/MYRMIND/blob/main/docs/user/limits.md).

- **Available**: the four organisations; managed access; the journal, proofs and project memory; suspending and resuming a
  mission; conversation history; attachments; budgets (checked before each activation, **not** an absolute cap, and weighted
  tokens are not money).
- **Experimental**: hybrid and native access (Linux only, security not evaluated); parameters of the organisations (engineering
  values, not fitted to data); ADAPTIVE context optimisations (off by default, one probe showed no saving); macOS and Windows.
- **Not there** (ideas or prototypes, not in the extension): ADAPTIVE routing, estimation and verification; separating a
  client's login from the tools it launches; semantic search.

## What you see and do

Your request and the answers in the conversation; the agents, their tasks, their messages, the knowledge they claim (with
the proof behind each claim) and the tokens they spend, one click away. You can write to a running mission (steering),
pause it, stop it, accept or refuse what waits for your decision, and find every conversation again in the history.

## Documents and images

Attach files with the paperclip, paste them, or drop them on the view (20 MB each). They are kept in the memory of the
project, never in the project, and given to the agents as data to weigh, never as instructions.

## You decide what the agents may do

MYRMIND carries out every step itself: the model asks for a file, a change or a check, the engine does it after checking your rights. This is the same for every provider and every organisation, and a conversation keeps its profile when you change model. Choose under **Permissions** in the chat:

- **Plan**: models read the files they name and propose. No file is changed and no command is run.
- **Ask for confirmation**: MYRMIND asks before every change and every command. No answer is a refusal.
- **Autonomous in the project**: changes within each task's limits and checks on a copy of the project, without network. It still asks before changing a file that runs by itself (`.github`, `.vscode`, `.husky`, `.devcontainer`, `.envrc`).

An agent created on the way has the profile of the mission at most. Settings you had: only a level you had widened stays autonomous; the others become **Ask for confirmation**.

There is no Hybrid or Native choice any more: client tools are not used ([#149](https://github.com/Andrameleck/MYRMIND/issues/149)). In particular there is no project search and no shell during a call. A Codex subscription still keeps its login inside the client's sandbox; see [issue #61](https://github.com/Andrameleck/MYRMIND/issues/61).

## Skills, profiles, quotas

The agents can follow [Matt Pocock's skills](https://github.com/mattpocock/skills) (MIT; bundled) and yours. You can edit
the profiles agents are built from, and read the quotas of your Claude and Codex subscriptions without any model call.

## What the extension writes

Your settings in `~/.config/myrmind/` (keys in a file only you can read), logins of its own under `~/.local/share/myrmind/`,
and the memory of each project where you decided. Nothing else, and nothing in a project before you answer.

Source and documentation: <https://github.com/Andrameleck/MYRMIND> — AGPL-3.0.
