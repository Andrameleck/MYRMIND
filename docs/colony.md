# Colony: a proposed redesign of the Hive mode

**Status: proposal, partly implemented.** `forum/colony.mjs` is a first launcher: it runs an existing hive (tickets,
parallel work on separate files, model and reasoning level per ticket, escalation after a rejection, stop when judgement
is needed), with a first architect and inspector. It is not reachable from the extension. There is no ticket packet,
blocking question, skill selection or arbiter yet. See [First comparison](#first-comparison) before going further.

## Why

The Hive mode mixes two models: a team led by an orchestrator, and a colony where agents take work by themselves. The
orchestrator plans, launches, watches, arbitrates and closes; long-lived agents re-read a growing context. On a
spreadsheet task (one run each) it cost 2,039 k weighted tokens against 775 k for Delegation, for the same hidden-test
score.

The colony keeps one rule: **memory is in the hive, not in the agents.**

| Ant colony | MYRMIND |
|---|---|
| The queen, to be satisfied | The human's request and its done criteria |
| The nest | Spec, tickets, traces, lessons on disk |
| An ant | A short-lived agent: one ticket, then it ends |
| Pheromones | Traces on a file or a ticket, which expire |
| Antennae | Short messages between agents, written on tickets |
| Castes | Roles: architect, builder, checker, arbiter, inspector |

## How it runs

![Colony: how it runs](diagrams/colony-run.svg)

Blue is an agent that works and then ends; green consumes no token.

**Life of a ticket**

![Colony: life of a ticket](diagrams/colony-life.svg)

## Who does what

There is no standing orchestrator. A **program** (the launcher) schedules, without any model. A model is called only for
judgement, and ends afterwards.

| Role | When | Reads | Produces |
|---|---|---|---|
| Architect | Once per request | The request, the project | Questions to the human, then spec and tickets (skills `grilling`, `to-spec`, `to-tickets`) |
| Builder | A ticket is ready | Its ticket packet | Code and tests, a delivery, notes for later ants |
| Checker | A delivery needs a check | The packet and the delivery | `pass`, or `fail` with evidence |
| Arbiter | A dispute, or a ticket rejected twice | That file only | A decision written on the ticket |
| Inspector | All tickets done | The request, done criteria, the result | A run of the result (browser included), new tickets or the report to the human |

A comment from the human during a run calls one agent that answers and edits tickets. The human keeps a single chat.

## The launcher

Deterministic code. It holds no memory of its own: everything is read from `.scratch/<hive>/`, so a restart resumes.

1. A ticket is **ready** when it is open and every ticket in `after` is `done` or `dropped`.
2. It starts one agent per ready ticket, in parallel only when their files do not overlap, up to a limit (default 3).
3. A delivery to check gets a checker from another provider than the author, when there is one.
4. It ends the run by calling the inspector.

An agent makes **one** `hive_next` call, delivers or checks, and ends. It never waits for more work.

## Model and reasoning level

The architect writes a level on each ticket, and the launcher applies this table, which the human can change in the
settings. It picks both the model tier and the reasoning level (today the Hive sets only the tier from the level; the
reasoning level is left to the orchestrator's judgement).

| Ticket level | Model tier | Reasoning |
|---|---|---|
| `simple` | light | low |
| `medium` | medium | medium |
| `hard` | medium | high |
| `expert` | expert | high |

- A missing tier is replaced by the nearest; a model without reasoning levels runs with its own.
- Escalation: after a first rejection, the ticket is relaunched one reasoning level higher. After a second, the arbiter
  may change the model.
- The checker uses the ticket's tier and reasoning level. The architect, arbiter and inspector run as `hard`.

## The ticket packet

What an ant receives, and nothing else by default:

- goal in a few lines, its ticket, its criteria and files;
- the names and signatures it relies on, and one summary per finished dependency;
- the live traces on its files and ticket;
- the messages addressed to the ticket;
- the skills the ticket names.

The full spec stays readable on demand.

## Discussion and traces

- A question is written on the ticket it concerns and marked as blocking or not.
- Not blocking: the ant states its assumption, goes on, and the checker sees the question.
- Blocking: the ant releases its ticket with the question and ends. The launcher starts an ant to answer it, then a new
  builder. Nobody waits while consuming.
- At most 6 messages per thread; after that, the arbiter.
- A trace about a file expires when that file has changed since. Decisions never expire.

## Skills

Every agent can use every skill. Listing them all costs a Claude agent about 7,000 tokens per step (estimate from the
code, mostly cache reads). So an ant gets the skills its ticket names, and the path of an index it can read to find
another, then reads that `SKILL.md`.

## Token rules

- Few, substantial tickets. An ant costs 30 to 50 k weighted tokens before doing anything sizeable (probe below).
  The architect merges tickets that always go together.
- Not every ticket is checked: `simple` tickets are covered by the inspector.
- Each ticket has an allowance; an ant that passes it is told once.
- The run has a budget. Reaching it stops new launches and asks the human.

## Failure paths

| Case | Behaviour |
|---|---|
| Agent crashes, times out or ends without delivering | The ticket is released; a second failure goes to the arbiter |
| Ticket rejected twice | Arbiter: rewrite the ticket, change model, or drop it and tell the human |
| Nothing ready, nothing running, tickets left | The arbiter gets the blocked list; never a silent stop |
| Two tickets need the same file | They run one after the other |
| Quota or provider unavailable | Another eligible model, else pause and tell the human |
| Human stops the run | Running agents are killed; the state on disk stays |
| Permissions "Project only" (Claude cannot run commands) | Checks that need a command go to an agent that can, else to the launcher's final report as unverified |

## What is lost

No one has a standing overview, so nobody notices a colony drifting. The inspector catches part of it; large runs add a
checkpoint every N tickets.

## What is reused

`forum/hive.mjs` already has tickets, claims, checks, traces, expiry of leases, allowances and a short-lived option. New:
the launcher, the packet, blocking questions, skill selection, the architect, arbiter and inspector prompts. The
Delegation and Team modes keep their orchestrator.

## What was tried

A script (not part of the repository) created a two-ticket hive and launched agents with no orchestrator model: Claude
Sonnet built, GPT Sol checked, four agents, both tickets done, 151 k weighted tokens, 7 to 32 s per agent. A first try
showed that an agent told to loop waits after its delivery, hence the single `hive_next` rule. Then `forum/colony.mjs`
ran three tickets, two of them in parallel: six agents, all done, about 282 k, the agents' 9 tests passing
(`scripts/ci/test-colony.mjs` covers the scheduling with scripted agents). Not tried: disputes, blocking questions, the human in the loop, permissions other than accepting edits.

## First comparison

The spreadsheet task, two steps, one run of each mode, Claude Sonnet and GPT Sol, with the launcher, the architect and the
inspector:

| | Delegation | Hive | Colony |
|---|---|---|---|
| Hidden tests | 35/35 | 35/35 | 35/35 |
| Typing in the browser | correct | correct | Enter skips a row |
| Weighted tokens | 775 k | 2,039 k | 2,713 k |
| Duration | 12 min | 20 min | 19 min |

The first step stopped unfinished (a ticket rejected twice, no arbiter). The colony cost more: about 700 k in checks, then
rework, one oversized engine ticket (457 k, then 385 k) and about 400 k for the architect and inspector. Checkers and
inspector had no browser and passed the faulty interface. One run proves little, but it does not support the hypothesis
that short-lived agents without an orchestrator cost less.

## How to judge it

The same spreadsheet task and hidden tests, several runs. It is worth keeping only if it passes as many tests as
Delegation at a cost clearly below the current Hive, and, on a task where Delegation fails some tests, passes more.

## Open questions

1. Does the architect's plan still need the human's approval before the first launch? Proposed: yes.
2. Does the colony replace the Hive mode, or sit beside it until measured? Proposed: beside it.
