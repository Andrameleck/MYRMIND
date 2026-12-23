# Scientific basis — working folder (D2)

Status: **provisional, 2026-12-23**. These files are the research base for the future scientific documentation (D3). They are not the final documents and they do not replace [docs/science.md](../science.md), the current page, whose own reference table (22 entries) is the starting point of the bibliography.

| File | Role |
|---|---|
| [references.bib](references.bib) | BibTeX base (71 entries: a count, not a measure of scientific quality), each with its provenance, its consultation level and the state of its metadata check |
| [bibliography-verification-20261223.json](bibliography-verification-20261223.json) | the raw record of the metadata check (Crossref and arXiv, 2026-12-23); repeat with `node scripts/docs/bibliography-verify.mjs` (online, not part of the CI) |
| [bibliography-notes.md](bibliography-notes.md) | method, levels of consultation, what was and was not verified, open points |
| [founding-documents-references.md](founding-documents-references.md) | D2b: references of the six founding PDFs, what they attribute to the literature, formalisms with page and code status |
| [scientific-matrix.md](scientific-matrix.md) | component × mechanism × source × code correspondence × evidence level × limits |
| [core.md](core.md), [solo.md](solo.md), [delegation.md](delegation.md), [team.md](team.md), [hive.md](hive.md), [knowledge-engine.md](knowledge-engine.md), [adaptive.md](adaptive.md), [bench.md](bench.md) | reference pages per component (problem, principles, foundations, formalisms, parameters, limits, code and tests, results, perspectives) |
| [related-projects.md](related-projects.md) | related projects, without ranking |
| [documentation-status.md](documentation-status.md) | state of D0–D8, canonical page of each component, maintenance rule |
| [gaps-and-plans.md](gaps-and-plans.md) | scientific gaps, open questions, and the preparatory outlines of D3 and D4 |

Offline structural check: `node --test scripts/ci/test-bibliography.mjs` (keys, required fields, identifier formats, duplicates, the citations written as an at-sign key in square brackets in these pages). It does not say that a source supports a claim.
