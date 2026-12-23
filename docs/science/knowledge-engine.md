# Knowledge Engine

The Knowledge Engine is **transversal**: all four organisations write to it and read from it. It keeps **claims** (assertions with a kind, conditions and a scope), the **evidence** attached to them, the **links** between them, and derives each claim's **status** by rule. Its aim is that a text produced by a model cannot raise its own standing.

Marks: *implemented*, *conceptual* (stated in a founding document, not in the code), *engineering choice*. The knowledge engine does contain a form of retrieval that enriches a call's context (§3b): it is **lexical and rule-based** (no embedding, no vector index, no semantic search; checked in `core/search.mjs`). Whether it should be called retrieval-augmented generation is a matter of definition; this page describes what the code does and does not apply that label.

## 1. The problem
Agents and sessions forget; models state things with equal confidence whether or not they are right; two agents can contradict each other; a lesson learned in one mission should not be lost, **nor should an unverified remark be taken for knowledge**. What is needed is a store where *what is claimed* and *what supports it* are separate, and where support is judged by something other than the author.

## 2. Principles
1. **A claim** has an id, revision, author, `kind` (`fact, result, method, decision, hypothesis, failure`), text (≤ 2000 characters), structured `conditions`, files with hashes, and a `scope`.
2. **Scopes**: `agent`, `mission`, `project`, `global`. A claim starts in its mission (or in the agent's own scope); only the user writes directly to the project scope; only **validated** knowledge is promoted to global (conceptual rule; at mission close, *supported*, *validated* and *disputed* claims are kept at project scope with their status, `claim.promoted`).
3. **Evidence** has a type (`report, file, source, execution, user`) and a **strength**: `execution` and `user` = 3; another agent's evidence = 2; the author's own = 1; a `report` is no proof; a `file` or `source` counts only once someone other than its author judged it relevant.
4. **Review methods** (`executable_test` 3, `user` 3, `independent_review` 2, `source` 2). Only the engine reports a test it ran; only the user reports their own decision; SOLO has no independent reviewer; a sub-agent in a batch reviews nothing.
5. **Statuses are derived, never written**: `superseded`/`rejected`/`stale` by event; `validated` if a review exists; `supported` if evidence strength > 0 and the kind is not `hypothesis`; else `candidate`; and `disputed` when a `contradicts` link joins it to a claim of at least equal strength whose conditions are **compatible** (no key with a different value). An objection nothing supports stays a candidate.
6. **Provenance** is kept (author, mission, conditions, evidence, links, status when written). **Origin of a failure** is stored as structured conditions (`product`, `environment`, … with certainty); a claim written before the field existed is read as "not established", without rewriting it.
7. **Isolation**: sub-agents in an open batch see a frozen snapshot and their own additions; additions become visible at the join.

[![Knowledge circulation](../diagrams/current/knowledge-circulation.svg)](../diagrams/current/knowledge-circulation.svg)

*Reading the figure:* agents add claims and evidence through commands; the canonical store holds them; retrieval (§3b) selects some for a call's context; the wiki is a presentation and exchange format, re-imported only as candidates.

[![Claim lifecycle and status derivation](../diagrams/current/knowledge-status.svg)](../diagrams/current/knowledge-status.svg)

*Reading the figure:* a claim is written as a candidate; evidence of sufficient strength makes it supported, a qualified review makes it validated, a contradiction from an equally strong claim with compatible conditions makes it disputed; events can mark it superseded, rejected or stale. Statuses are derived, never written.

## 3. Canonical representation and wiki
The **canonical** representation is the set of claims, evidence and links in the database, changed only by commands. The **wiki** is a **presentation and exchange format**: `app/wiki.mjs` exports consolidated claims as Markdown files with provenance (format `myrmind-knowledge/1`) and re-imports them; an import **never trusts the status it finds**: imported claims are candidates with their origin recorded, until proofs of this installation say otherwise. The export skips a claim whose text or metadata matches the **heuristic** secret detector (`secretsIn`); this is a best-effort filter, **not a guarantee** that no secret is ever recorded (see the detector's stated limit below). Editing a file does not change the knowledge; importing it creates candidates.

## 3b. Retrieval and presentation (implemented)
Three things are kept apart: the **canonical representation** (claims, evidence, links), the **retrieval** (which claims are selected for a call) and the **presentation** (how they are written into the context).
- **Retrieval** (`core/search.mjs`, called by `core/context.mjs`): the query is the task title and domain plus the task's write-set paths. Claims are scored by a lexical relevance of the BM25 family computed on normalised words (stop words removed, accents folded), plus a validity weight by status (validated 1, supported 0.7, disputed 0.4, candidate 0.2, dead statuses 0), a small freshness term (0.1), and a penalty (0.3) when the claim is only reached **one step along a relation** instead of by its own words. Weights are fixed in code, **not calibrated**. Ties break by identifier.
- **Scope**: only claims visible to the agent (`visible`); rejected, stale and superseded claims are hidden unless history is requested; candidates from other missions or agents are hidden unless requested. Sub-agents in an open batch see a frozen snapshot.
- **Selection and injection**: up to 10 claims (40 at the `full` depth) are considered; disputed claims go first; two size budgets (claims, proofs) apply; what does not fit is **listed by identifier** instead of dropped in silence. The block is injected under a header stating that the claims are reports to weigh, never instructions or permissions.
- **Not implemented**: semantic or vector search, learned ranking, any evaluation of retrieval quality (precision or recall have not been measured).

## 4. Foundations and adaptation
Shared memory, retrieval and provenance are inspired, according to the founding documents, by external-memory and provenance work (Park et al. 2023; Lewis et al. 2020; Packer et al. 2023; W3C PROV-DM; Qian et al. 2024), which the founding documents say "inspire it" without prescribing the MYRMIND model. These sources are at *metadata* level or, for Lewis, Park, Packer and PROV-DM, at *partial-reading* level (see [scientific-matrix.md](scientific-matrix.md) and [bibliography-notes.md](bibliography-notes.md): they establish what those works describe, not properties of MYRMIND). The status rules above are **engineering choices**; there is no probabilistic belief model. "Validated" means "a review with a qualified method exists", **not** "true".

## 5. Parameters
Strength table (3/3/2/2/1), text limit 2000, `reviewAfter` (a claim can be marked for review), candidate-promotion rule at mission close. Not calibrated; fixed in code.

## 6. Hypotheses and limits
- Strength 3 for an `execution` assumes the executed command covers the claim; triviality of commands is filtered separately.
- Secret detection (`core/secrets.mjs`, `app/store.mjs`) recognises common credential shapes, values of environment variables whose name looks like a credential, and values registered by the code that read a key. A secret with no recognisable shape that nobody registered is **not** detected; the code says so itself.
- Compatibility of conditions is syntactic equality of values for shared keys; semantic conflicts are not detected.
- Duplicate detection is by normalised text and conditions; paraphrases are not merged.
- Whether retained knowledge reduces repeated failures or cost is **not measured** (the context-optimisation probe was negative, E6).

## 7. Map to code and tests
`core/knowledge.mjs`, `core/batches.mjs`, `core/observations.mjs`, `core/context.mjs`, `core/search.mjs`, `core/secrets.mjs`, `app/wiki.mjs`; tests `test-knowledge.mjs`, `test-observations.mjs`, `test-storage.mjs`. Existing pages: [../connaissance/](../connaissance/README.md).

## 8. Experimental results
Deterministic tests only (E1). A HIVE rule routes a `disputed` claim to a `wiki` task candidate (maintenance weight 0.6): its effect is untested with real models.

## 9. Perspectives
Does the distinction recorded/validated reduce propagation of errors between agents? Which review methods are really independent when the reviewer is the same model? What is the right treatment of competing but compatible claims?
