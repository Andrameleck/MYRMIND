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

**Claude is available through an Anthropic API key only.** The API is billed separately from a Claude subscription, and an
API access has no client tools. Access through a Claude subscription was removed in 0.6.15: your configuration and files
are kept ([#61](https://github.com/Andrameleck/MYRMIND/issues/61)).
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

**In this version, Codex runs in Managed only**, whatever the level: Hybrid and Native are suspended until its login is
kept out of reach of its tools ([#61](https://github.com/Andrameleck/MYRMIND/issues/61)). Your level is kept.

The level chooses which execution modalities are allowed; none of them switches MYRMIND's sandbox off, and a level allows a modality without obliging its use.

- **Managed access** (default): the models answer and MYRMIND carries out every step in the project and the folders you allow. Subscription clients such as Codex get no tools of their own.
- **Hybrid access allowed**: also lets a client read, search and run commands with its own tools in a private, read-only copy of the project. MYRMIND applies any change through its own application checks.
- **Native access allowed**: also lets a client change files with its own tools in a private, writable copy; MYRMIND compares the changes with the original and applies them within its write limits (not a check that they are correct or safe).

Clients stay inside MYRMIND's sandbox with their own approvals off and have no direct access to the external network, but data can still travel through the authorised channel to their provider. Which capabilities a modality gives depends on the access method: API accesses have no tools. The hybrid and native modalities need Linux with bubblewrap; without it MYRMIND does not run a client of your subscriptions with tools (Windows, macOS: follows from the code, not tested; remote environments: not established). Known limit: in tests with a stand-in client, tools running in the client's sandbox could reach the login the client uses; how this plays out in a real signed-in session has not been evaluated, and the separation prototypes are not part of MYRMIND (see issue #61). No leak of real credentials has been observed, but the tests used no real credential, so this is not evidence that there is no risk. MYRMIND asks you each time you raise the level.

## Skills, profiles, quotas

The agents can follow [Matt Pocock's skills](https://github.com/mattpocock/skills) (MIT; bundled) and yours. You can edit
the profiles agents are built from, and read the quotas of your Codex subscription without any model call.

## What the extension writes

Your settings in `~/.config/myrmind/` (keys in a file only you can read), logins of its own under `~/.local/share/myrmind/`,
and the memory of each project where you decided. Nothing else, and nothing in a project before you answer.

Source and documentation: <https://github.com/Andrameleck/MYRMIND> — AGPL-3.0.
