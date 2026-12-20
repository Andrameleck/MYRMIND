# Tests instables connus

Un test ne doit être ni désactivé ni assoupli pour masquer un échec. Ceux-ci sont signalés tant que leur cause n'est pas établie.

## `test-final-check.mjs` : « HIVE: with nothing the engine can run, no final check is announced; the work keeps the validation it was given and is not called verified »

- **Observé** : une fois pendant la suite complète (`node --test scripts/ci/*.mjs`) sur la branche de l'issue #3 (poste local, suite lancée en parallèle). Un autre échec isolé, non identifié, avait été vu une fois sur `dev` après la fusion de l'issue #2 : on ne sait pas si c'est le même test.
- **Non reproduit** : 6 exécutions du fichier seul, 5 exécutions de la suite complète, et la CI (3 systèmes) verte à chaque fois.
- **Hypothèse (non vérifiée)** : ce fichier lance de vrais processus shell dans le bac à sable ; une charge élevée de la machine pourrait fausser un enchaînement dépendant du temps. Aucune preuve.
- **État** : test inchangé, surveillé. Si l'échec revient, capturer la sortie complète du test (`--test-reporter=spec`), la charge de la machine et l'ordre des événements du journal, avant toute modification.

## Missions HIVE sous la charge de la CI complète (observé le 2026-12-20, PR #34)

- **Observé** : au premier passage du job `core` de la PR #34 (suite complète lancée par motif sur un runner à 4 cœurs, 379 tests), quatre tests de missions HIVE de fichiers différents ont échoué : « hive: production, repairs, verification and coordination are told apart… » (`something was produced`), « hive: operations and decisions are journaled… » (`hive: 0 operations`), « a check refused because it holds a secret… » (`hive: the refusal is in the journal`), « HIVE: the check of the whole objective is run by the engine… ». À la relance du seul job, **tout est passé** (11 min 3 s) ; en local (22 cœurs) la suite passe à chaque fois.
- **Hypothèse (non vérifiée)** : même cause que ci-dessus : une mission HIVE décide selon l'horloge ; une machine chargée peut la faire passer avant qu'une action ait eu lieu. Le passage à la suite complète par motif (PR #33) a augmenté la charge simultanée.
- **État** : tests inchangés, rien assoupli. Si l'échec revient, capturer la sortie complète (`--test-reporter=spec`), le nombre de cœurs et l'ordre des événements du journal. Piste à étudier avant toute modification : limiter la concurrence (`--test-concurrency`) du job `core`, ou rendre les missions HIVE indépendantes de l'horloge réelle (horloge injectée).
