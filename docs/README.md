# Base de connaissance de MYRMIND

Ce dossier est la mémoire du projet : ce qu'il est, ce qui a été décidé, ce qui a changé et quand, ce qui reste à l'état d'idée. Ne pas la confondre avec le wiki que MYRMIND donne à ses agents (`app/wiki.mjs`).

## Comment la lire

| Dossier | Contenu | Règle d'écriture |
|---|---|---|
| [models/](models/) | Les six documents fondateurs en PDF : CORE, ADAPTIVE, SOLO, DELEGATION, TEAM, HIVE | Ne se modifient pas ; une évolution d'un principe passe par le journal |
| [connaissance/](connaissance/README.md) | L'état courant, une page par sujet | **Se corrige** : chaque page dit son statut (à jour, partiel, historique), sa date et ses sources |
| [journal/](journal/README.md) | La chronologie : ajouts, modifications, décisions, idées, avec le pourquoi et les liens (issues, PR, pages) | **Ne s'écrit qu'en ajoutant** ; on ne réécrit pas une entrée passée |
| [idees/](idees/README.md) | Ce qui n'est ni une issue ni du code : pistes, candidates écartées et pourquoi | Un statut par idée : ouverte, retenue, écartée |
| [historique/](historique/README.md) | Bilans et analyses de chantiers terminés, conservés tels quels | Lecture seule |

Les documents de ce dossier qui ne sont pas encore rangés dans `connaissance/` sont listés ci-dessous par thème.

**Documentation de référence (anglais, plusieurs niveaux de lecture).** [science.md](science.md) (point d'entrée scientifique), [science/overview.md](science/overview.md) (MYRMIND, CORE, quatre organisations), [science/hive.md](science/hive.md), [science/experiments.md](science/experiments.md) (résultats observés et leur portée), [technical/hive.md](technical/hive.md) (cartographie technique), [diagrams/](diagrams/README.md) (figures actuelles dans `current/`, anciennes figures historiques), [science/](science/README.md) (bibliographie, formalismes et paramètres). Pages par composante : [CORE](science/core.md), [SOLO](science/solo.md), [DELEGATION](science/delegation.md), [TEAM](science/team.md), [HIVE](science/hive.md), [Knowledge Engine](science/knowledge-engine.md), [ADAPTIVE](science/adaptive.md), [BENCH](science/bench.md). Documentation utilisateur : [FAQ](user/faq.md), [lexique](user/glossary.md), [limites](user/limits.md).

## Par thème (documents encore à la racine de `docs/`)

**Architecture et modes.** [architecture](architecture.md), [spécification du socle](spec-socle.md), [les quatre modes (conception du 14 déc., historique)](conception-modes.md), [boucle de SOLO](solo-boucle.md), [capacités](capacites.md), [configuration](configuration.md), [installation](installation.md).

**Événements, mesures, preuve.** [événements](evenements.md), [mode d'observation](mode-observation.md), [composition de l'entrée](composition-entree.md), [valeur vérifiée et coûts](valeur-verifiee-et-couts.md), [ventilation des coûts sur journaux réels](ventilation-couts-journaux-reels.md), [niveaux de preuve](niveaux-de-preuve.md), [origine des échecs](origine-des-echecs.md), [observations de compétence](observations-competence.md), [secrets et journal](secrets-journal.md), [inventaire des données internes](inventaire-donnees-internes.md).

**ADAPTIVE (phase 1 et suite).** [audit](audit-adaptive.md), [plan d'intégration](plan-integration-adaptive.md), [matrice de conformité](matrice-conformite-adaptive.md), [bilan de la phase 1](bilan-phase-1-adaptive.md).

**Expériences et validation.** [protocoles](protocoles-experimentation.md), [missions expérimentales](missions-experimentales.md), [références expérimentales](references-experimentales.md), [analyse du palier 0](analyse-palier0.md), [benchmark](benchmark.md), [validation de l'adaptateur de l'extension](validation-adaptateur-extension.md), [tests instables](tests-instables.md), [science](science.md).

**Phase 2 (économies de tokens).** [audit du contexte transmis aux modèles](audit-contexte-phase-2.md) : constats chiffrés, cartographie, candidates classées par bénéfice, risque et coût.

**Bilans et plans encore actifs.** [plan d'intégration cognitive](plan-integration-cognitive.md), [revue de cohérence des stratégies](revue-coherence-strategies.md), [matrice de parité](matrice-parite.md), [bilan SOLO, DELEGATION, registre](bilan-solo-delegation-registre.md), [bilan de la version expérimentale](bilan-version-experimentale.md).

**Historiques conservés (ne décrivent pas l'état courant).** [feuille de route des options non implémentées](roadmap.md), [les quatre modes, implémentation d'origine](historique/modes.md), [conception des modes du 14 décembre 2026](conception-modes.md), [audit ADAPTIVE sur 0.4.0](audit-adaptive.md), [matrice de conformité sur 0.4.0](matrice-conformite-adaptive.md).
