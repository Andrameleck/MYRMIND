# Security policy

MYRMIND is an experimental project maintained by one person. This page says how to report a problem, and states one known limit that you should read before raising the permission level.

## Known limit on credentials (issue #61)

**From 0.6.17**, a Claude subscription runs the official Claude Code with its own login folder mounted, read and write, in
its sandbox; the client gets no tool, so nothing a model does there reaches the file, and MYRMIND neither opens nor copies
it. The client's channel reaches Anthropic's hosts only. Not checked with a real call. A Codex subscription runs in Managed
only, provisionally (since 0.6.15): its login file is still mounted in its sandbox. Claude through an API key runs no
client and no tool. What follows applies to versions before 0.6.15.

**Since 0.6.16 (#149)** no client is given tools: MYRMIND carries out every step and the former Hybrid and Native choices are not offered. A Codex subscription still keeps its login inside the client's sandbox. The text below describes earlier versions and the code kept.

**Versions and levels concerned.** MYRMIND can run Claude Code or Codex with their own tools. In version **0.6.0** (the one distributed through the Marketplace at the time of writing) the permission levels are named *Project only*, *Approve for me* and *Full access*; from **0.6.1** (not yet published) they are named *Managed access*, *Hybrid access allowed* and *Native access allowed*. The stored identifiers are the same. The levels that let a client use its own tools are *Approve for me* / *Full access* (0.6.0) and *Hybrid access allowed* / *Native access allowed* (0.6.1). Only version 0.6.0 was used in the experiments; nothing is said about other versions.

**What was observed.** In tests with a stand-in client and **synthetic** secrets, a tool started by the client could read and modify the client's login file and read its environment. Real, **unauthenticated** Claude Code and Codex clients were also seen trying to reach the network and reading their login file when asked for their status.

**What was not observed.** What happens in a real signed-in session has **not been evaluated**. The tests deliberately used no real credential, so the absence of an observed leak is **not** evidence that there is no risk. Separation prototypes were tried; none is part of MYRMIND.

**The default level** (*Project only* / *Managed access*) gives clients no tools of their own. This is **not** a general guarantee of safety: data can still travel to your provider through the authorised channel, and the private copy of the project is not a full isolation.

**Reasonable precautions for now.** None of these is a guarantee.
- Keep the default level unless you need a client's own tools, and do not raise it on a machine or an account whose exposure would be serious.
- Keep secrets out of the projects you open.
- A **dedicated account or subscription** may reduce the extent of the consequences of an exposure; it does not prevent one.
- If you suspect that a credential was exposed, these are **different actions**, to be taken according to the provider's own documented procedure: renew the client's login; revoke the sessions; revoke or rotate the keys; review the account's recent activity. Logging in again does **not** necessarily invalidate earlier credentials, and this page does not say which action suits which provider.

**State of the investigation.** Experiments on how to separate the client's credentials from its tools are done with stand-in clients; the study of a simulated provider (preliminary results on the API path only) and of separation by system identity (not run) are in preparation. No fix is claimed. Details: [docs/idees/](docs/idees/securite-identifiants-61-f1b-resultats.md) (French).

## Reporting a vulnerability

GitHub's *private vulnerability reporting* is the intended channel, but **it is not enabled on this repository at the time of writing** and this page will be updated when it is. Until then:

- do **not** publish the details of a vulnerability, and do not post credentials or tokens anywhere;
- you may open a public issue that only says that you have a security report to make, without any technical detail, and ask for a private way to send it;
- use synthetic data in any reproduction.

This is a best-effort project: I will try to acknowledge reports but cannot promise response or fix times.

## Supported versions

Only the latest version of the development line receives fixes, on a best-effort basis. Older versions, including those already published in the Marketplace, are not maintained. Security-relevant changes are noted in the [CHANGELOG](CHANGELOG.md).
