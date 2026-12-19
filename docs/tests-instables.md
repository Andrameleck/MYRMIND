# Tests instables connus

Un test ne doit être ni désactivé ni assoupli pour masquer un échec. Ceux-ci sont signalés tant que leur cause n'est pas établie.

## `test-final-check.mjs` : « HIVE: with nothing the engine can run, no final check is announced; the work keeps the validation it was given and is not called verified »

- **Observé** : une fois pendant la suite complète (`node --test scripts/ci/*.mjs`) sur la branche de l'issue #3 (poste local, suite lancée en parallèle). Un autre échec isolé, non identifié, avait été vu une fois sur `dev` après la fusion de l'issue #2 : on ne sait pas si c'est le même test.
- **Non reproduit** : 6 exécutions du fichier seul, 5 exécutions de la suite complète, et la CI (3 systèmes) verte à chaque fois.
- **Hypothèse (non vérifiée)** : ce fichier lance de vrais processus shell dans le bac à sable ; une charge élevée de la machine pourrait fausser un enchaînement dépendant du temps. Aucune preuve.
- **État** : test inchangé, surveillé. Si l'échec revient, capturer la sortie complète du test (`--test-reporter=spec`), la charge de la machine et l'ordre des événements du journal, avant toute modification.
