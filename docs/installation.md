# Installation

## Requirements

- **Node.js 22.13 or later** (the engine uses `node:sqlite`). The extension looks for it on your `PATH` or in the setting
  `myrmind.node`; it never installs it. Without it, the view says so.
- A client or an API for the models you want: the Codex command-line client (signed in with a login of MYRMIND's
  own, see below), an Anthropic API key for Claude (billed separately from a subscription), or any server that speaks
  chat/completions.
- On Linux, `bubblewrap` (`bwrap`) is needed to run a test command or a client with tools in a sandbox. Without it a
  mission can still run, but you validate the result yourself.

## Marketplace

Publishing is manual and controlled: see [publication.md](publication.md) (French).

Install **MYRMIND** from the Extensions view. The extension carries its own engine (`engine/` inside the package): there is
nothing to set up apart from Node.js. An update keeps your configuration, which lives outside the extension
(`~/.config/myrmind/`).

## From the repository

```bash
scripts/install-extension.sh      # packages and installs the extension, then reload the VS Code window
```

On a remote VS Code (SSH, WSL, container) the extension is installed on the remote side; bump `vscode/package.json`
`version` for each install, or VS Code keeps the files of the version it already has.

## A login of MYRMIND's own

A subscription is used through its client, with a login folder **separate from your everyday one**:

```bash
CODEX_HOME=~/.local/share/myrmind/codex-home codex login
```

For Claude Code, install it, add a `claude` provider and press *Sign in* (or run `claude auth login` with
`CLAUDE_CONFIG_DIR` set to the provider's folder). Your usage is counted against your own plan;
the conditions that apply are in [configuration.md](configuration.md).

Your everyday login (`~/.codex`, `~/.claude`) is never used unless you allow it explicitly for a provider.

## Coming from an earlier version

On the first opening, MYRMIND reads (never modifies) the configuration of the earlier engine (`providers.json` in the
extension's storage or in the repository's `config/`) and creates its own at `~/.config/myrmind/config.json`; the keys file
(`keys.env`) and your skills folder are used as they are, and the earlier history is added to the history, read only.
Nothing of yours is deleted: `.scratch/`, `.forum/`, `.myrmind/wiki`, `config/` and `dsh/` stay where they are.
The earlier engine can be recovered from the Git tag `restore/legacy-architecture-2026-12-17`.

Livraison d’une nouvelle version (vérifications, VSIX, installation, contrôle des données) : `bash scripts/deliver.sh`, voir `AGENTS.md`.
