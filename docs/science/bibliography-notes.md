# Bibliography — method, levels and limits (D2)

## What was done
1. **Starting set.** The 22 references of [docs/science.md](../science.md) (checked there on 2026-12-12, with their own consultation levels F, A, M, B) were taken over **with those levels, not re-read**. The six founding PDFs were not modified and were not mined line by line for references in D2 (see "Not done").
2. **Additions (24).** Foundations and syntheses for the components of MYRMIND (stigmergy, response thresholds, bounded rationality, coordination, contract net, transactive memory, collective intelligence, value of information, intelligent agents, ant colony optimisation) and contemporary LLM-agent works (AutoGen, MetaGPT, CAMEL, generative agents, ReAct, Reflexion, FrugalGPT, RouteLLM, AI-agents-that-matter, lost-in-the-middle) and experimental methodology (variance in benchmarks, deep-RL reproducibility). Consultation level **M** for all of them: only the metadata was checked.
3. **Metadata check.** Each entry with a DOI was resolved on Crossref, each arXiv entry on the arXiv API, on 2026-12-23; the title returned was compared with the title recorded ([record](bibliography-verification-20261223.json)). Result: 43 exact or equivalent matches; **2 entries not matched in Crossref** (the two ESEM 2026 papers of `science.md`, #19 and #21: their DROPS record is reachable, their DOI does not resolve in Crossref yet); 1 title that changed between arXiv versions (Zhang et al., #6: the `science.md` title is that of v3); 1 Crossref author list missing (Bonabeau et al. 1996: authors added by hand) ; 1 title-spacing artefact (Grassé 1959). One identifier error of my own was caught by the check and corrected (the arXiv id of Bouthillier et al.).
4. **Offline structural test** (`scripts/ci/test-bibliography.mjs`).

## What this does and does not say
- **Metadata verified ≠ scientifically verified.** A matching title and identifier says the reference exists as described. It does not say that the source supports any statement of MYRMIND, that its method is sound, or that its result transposes to LLM agents.
- **Levels** (kept in each entry's `note`): **F** full text consulted for the passages relevant to `science.md` (a previous consultation, *not repeated here*); **A** abstract or primary record only; **M** metadata only; **B** industrial article read. For the 24 additions the level is **M**: their descriptions in the matrix come from the known content of the works and **must be confirmed by reading in D3**.
- `venue_claimed` fields repeat the publication venue stated in `science.md`; D2 did not re-check venues.
- **Negative and contradictory results are included** (self-correction limits, debate critiques, "why multi-agent systems fail", capable models outgrowing collaboration, factorial comparison). No counter-evidence was added artificially: where a mechanism has none in the base, the matrix says so.
- Unsourced statements of the project are to be classified in D3 as: definition · design decision · internal experimental observation · software behaviour supported by code and tests · hypothesis.

## Not done (to do before the bibliography can be called complete)
- Authors' lists of the two ESEM 2026 entries (family names only), pages of some arXiv-only entries, venue verification for entries claimed as peer-reviewed.
- References cited **inside the six founding PDFs** (to extract and compare; PDFs unchanged).
- Reading, not only matching, of the 24 additions, and of related-project papers.
- Topics with no entry yet: division of labour beyond thresholds, knowledge provenance and revision, resource allocation theory, model-selection beyond routers, coordination costs in LLM teams (partly covered by `science.md` #9, #10), organisational theory of delegation.
- Verification of the claims `science.md` makes in its concept table against the *current* code (the table cites a retired architecture; see [gaps-and-plans.md](gaps-and-plans.md)).
