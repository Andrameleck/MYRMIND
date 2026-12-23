# Documentation status (D0–D8) and canonical documents

Status at **24 December 2026**, version **0.6.1** installed. This page is the one place that says what is finished and what is not; it replaces no reference page. The numbering D0–D8 is the one of the documentation project; the mapping of each code to its content below is how it was applied, not a new scheme.

## Canonical document of each component
| Component | Canonical reference | Older or complementary pages (not competing) |
|---|---|---|
| CORE | [core.md](core.md) | [../architecture.md](../architecture.md), [../evenements.md](../evenements.md) |
| SOLO | [solo.md](solo.md) | |
| DELEGATION | [delegation.md](delegation.md) | |
| TEAM | [team.md](team.md) | [../observations-competence.md](../observations-competence.md) |
| HIVE | [hive.md](hive.md) | [../connaissance/](../connaissance/README.md) (liveness) |
| Knowledge Engine | [knowledge-engine.md](knowledge-engine.md) | [../connaissance/](../connaissance/README.md) |
| ADAPTIVE | [adaptive.md](adaptive.md) | [../audit-adaptive.md](../audit-adaptive.md), [../matrice-conformite-adaptive.md](../matrice-conformite-adaptive.md) |
| BENCH | [bench.md](bench.md) | experiments: [experiments.md](experiments.md) |
| Parameters and formalisms (inventory) | [parametres-et-formalismes.md](parametres-et-formalismes.md) | |
| Capabilities, configuration, installation | [../capacites.md](../capacites.md), [../configuration.md](../configuration.md), [../installation.md](../installation.md) | |
| Users | [../user/faq.md](../user/faq.md), [../user/glossary.md](../user/glossary.md), [../user/limits.md](../user/limits.md) | |
| Delivery records | [../technical/delivery-records.md](../technical/delivery-records.md) | |
| Security notice | [../../SECURITY.md](../../SECURITY.md) | |

## State by phase
| Phase | Content | State |
|---|---|---|
| D0 | audit and proposal of the documentation tree, investigations | **Done** (proposal accepted and applied in the tree: `science/`, `technical/`, `user/`, `diagrams/current`) |
| D1 | strategy for versioned documentation and publication | **Done** as a strategy; the alignment of the embedded README and the Marketplace page is **deferred** (see below) |
| D2 | bibliography base and metadata check | **Done within its scope**: 71 entries with a metadata check; a metadata match is not a scientific verification |
| D2b | reading of the sources and verification of the scientific claims | **Partial.** Read in part (level P): Lewis 2020, Park 2023, Packer 2023, Liu 2023, FrugalGPT, Russo 2018, PROV-DM, Henderson 2018, Kapoor 2024; abstract and reference list of Theraulaz 1998. **Not read**: the response-threshold papers (body), Dung 1995, the organisation and transactive-memory sources, Simon 1955, Cormack 2009, Smith 1980. One formula correspondence verified (competence estimate = Beta posterior mean). The origin of the HIVE response function is **not established** |
| D3 | reference page per component, ten headings, distinction inspiration / concept / hypothesis / engineering / implemented / checked / validated | **Done** for CORE, SOLO, DELEGATION, TEAM, HIVE, Knowledge Engine, ADAPTIVE, BENCH. Scientific sections stay **provisional** where the source was read at metadata level |
| D4 | related projects | **Done as a first descriptive map**: summaries by an automatic fetcher, no version tied, no direct section-level verification (see its §7) |
| D5 | user documentation (README positioning, FAQ, glossary, limits, capability matrix, configuration) | **Done within a defined scope**: capability matrix by dimension; configuration and capabilities re-read against the code; `installation.md` read and consistent with the engines field. The embedded README, UI texts and distributed documentation were **not touched** |
| D6 | diagrams | **Done within a defined scope**: 12 component figures plus earlier ones; contrast of the palette checked deterministically; browser renders looked at; **GitHub rendering not verified**; 360 px text about 6 px (unchanged) |
| D7 | consistency, checks | **Done within a defined scope**: link test over `docs/`, figure freshness test, bibliography structure test, positioning identical in the entry pages. Semantic consistency across pages is by reading, not automated |
| D8 | maintenance rules | **Rule stated** below; not enforced automatically |

## Not verified, deferred, awaiting the maintainer
- **Not verified**: GitHub rendering of the figures; full text of most sources; section-level links for related-project statements; whether real providers behave as the four API adapters assume.
- **Deferred**: alignment of the embedded README, UI texts and the Marketplace page with these pages (a separate delivery decision; nothing here ships in the VSIX).
- **Open studies**: [#92](https://github.com/Andrameleck/MYRMIND/issues/92), [#93](https://github.com/Andrameleck/MYRMIND/issues/93), [#100](https://github.com/Andrameleck/MYRMIND/issues/100) (unused `cost` weight of TEAM, kept outside milestone 0.7.0).
- **Depends on the maintainer**: activation of GitHub private vulnerability reporting (then `SECURITY.md` is updated); where delivery records are stored; any future step of the simulated-provider protocol.

## Maintenance rule
A change to the engine that can affect a formalism, a capability or a guarantee **updates the corresponding document in the same pull request**: the component page of the table above, the capability matrix, and `parametres-et-formalismes.md` if a parameter changes. A claim in a reference page is classified as *implemented*, *checked*, *validated experimentally* or *hypothesis*; a source read only at metadata level is never cited as establishing a property of MYRMIND.
