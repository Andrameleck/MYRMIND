# Références expérimentales des décisions (issue #1)

19 décembre 2026. Phase 1 d'ADAPTIVE, prérequis des issues #2 à #10. **Aucun comportement du moteur n'est modifié** : ce sont des fichiers de test.

## À quoi ça sert
Les prochaines issues vont changer ce que le moteur *observe* (observations qualifiées, nouveaux événements, mode d'observation). Pour savoir si une décision d'organisation a bougé à cause d'une correction voulue ou d'une erreur, il faut un point de départ. Ces références figent **ce que les quatre organisations décident** sur des scénarios fixes du simulateur : qui est recruté, qui prend quelle tâche (`task.assigned`, `task.leased`), quelles ressources sont choisies, quelles observations de compétence sont écrites (`competency.observed`), quelles décisions organisationnelles sont prises (arbitrage de TEAM, effectif de HIVE, lots de DELEGATION), comment chaque tâche se termine.

## Ce qui est gelé
- **Fichier** : `scripts/ci/references/sim-decisions.json` (33 cas, 1 677 décisions).
- **TEAM** (organisation la plus sensible à l'issue #2) : 15 cas, cinq formes de problème (`mixed`, `interdisciplinary`, `uncertain`, `evolving`, `parallel`) × trois graines. On y trouve 24 changements d'affectation après un refus et 175 observations de compétence (dont 84 échecs).
- **SOLO, DELEGATION, HIVE** : 6 cas chacun (trois formes × deux graines), en réutilisant le simulateur existant.
- **Pour chaque cas** : mode, forme, graine, nombre de tâches, part de revues par les pairs, liste ordonnée des décisions, empreinte (SHA-256 tronqué) et résumé. **En tête de fichier** : version de l'extension, version du schéma, paramètres par défaut du simulateur, version de Node, commit d'origine (informatif, non comparé).
- Les décisions ne contiennent ni identifiants dérivés d'un numéro de séquence, ni dates d'expiration : un événement ajouté sans effet sur les décisions (issues #7 et #8) ne change rien aux références.

## Garanties
- **Sans appel réel** : réponses scriptées du simulateur uniquement (`model: 'scripted'`).
- **Reproductible** : horloge logique du simulateur ; le test remplace `Date.now` et `Math.random` par des fonctions qui échouent pendant la génération, donc ni l'heure réelle ni la charge de la machine n'interviennent. Deux générations donnent des fichiers identiques.
- **Détecte une modification d'affectation** : trois épreuves dans le test (référence falsifiée, monde scripté plus sévère, cas ajouté ou manquant) et deux modifications réelles du moteur essayées à la main puis annulées (a priori de `core/competency.mjs` : `t1` passe de `member-1` à `member-2` dans `squad-interdisciplinary-s3` ; filtre des observations : trois tests échouent).
- **Aucune rigidité en usage normal** : rien du moteur ne lit ces fichiers.

## Quand les régénérer
Seulement à dessein, avec `node scripts/update-references.mjs`, et en expliquant dans la pull request quelles décisions ont bougé et pourquoi. Un test rouge de `scripts/ci/test-references.mjs` affiche la première décision qui diffère (cas, rang, attendu, obtenu).
Ordre prévu : l'issue #2 produira une différence attendue et expliquée sur TEAM ; les issues #4, #7 et #8 n'en doivent produire aucune.

## Ce que les scénarios ne couvrent pas (documenté, volontairement)
Le simulateur n'utilise ni ressources déclarées ni commandes de contrôle du moteur. Donc, dans ces 33 cas, **il n'y a aucune décision de ces types : `routing.decided`** (le routage se décide sur des ressources déclarées, absentes ici), **`loop.decided`** (la boucle de SOLO 0.4.0 décide sur des contrôles exécutés par le moteur), **`task.stalled`** et **`task.quarantined`** (aucun cas simulé ne les atteint). Ces types sont dans la projection (ils seront comparés dès qu'un cas les produira) ; le fichier le dit dans `coverage.notCovered`, et un test vérifie que cette liste reste vraie.
Conséquence : un changement de routage ou de boucle SOLO n'est **pas** détecté par ces références ; il l'est par `test-solo-loop`, `test-diagnosis` et les tests de politiques de routage. Les étendre est un autre chantier, hors du périmètre de l'issue #1.

## Intégrité de la référence
Chaque cas porte une empreinte de ses décisions. L'empreinte n'est qu'un raccourci : le test la recalcule sur les décisions enregistrées et refuse une référence modifiée à la main, que l'on ait touché les décisions sans l'empreinte ou l'empreinte sans les décisions.

## Limites
- Le simulateur ne dit rien des vrais modèles : ces références protègent la **logique de décision**, pas la qualité réelle.
- La boucle SOLO 0.4.0 (`loop.decide`) n'apparaît dans la référence de SOLO que si le scénario simulé passe par elle ; ses propres tests (`test-solo-loop`) restent la garantie principale.
- Ce sont des références *de test*, pas des mesures : un changement de scénario ou de simulateur les rend caduques et il faut alors les régénérer.
