# Bilan de clôture de la phase 1 d'ADAPTIVE

20 décembre 2026. Les dix issues du jalon 0.5.0 (#1 à #10) sont fermées et fusionnées dans `dev` (PR #11 à #22). `main` et la Marketplace n'ont pas été touchés. Suite de tests : 341 tests, 32 fichiers, tous verts ; typecheck propre ; CI verte (`core`, `package`, `test` ×3 OS). Aucun appel réel de modèle n'a été fait pour la clôture.

## 1. Opérationnel (dans les quatre organisations, sauf mention)

| Issue | Ce qui fonctionne | Où |
|---|---|---|
| #1 | Affectations de référence de TEAM figées avant tout changement des observations | `test-references` |
| #2 | Seules les observations **admissibles** (preuve, origine, doublons) alimentent l'estimation de compétence | `docs/observations-competence.md` |
| #3 | Les revendications d'échec portent l'origine du diagnostic (produit / environnement / inconnu, établie ou non) | `docs/origine-des-echecs.md` |
| #4 | La boucle de SOLO dit qui répond du contrôle (`loop.decided.proof`) | `docs/niveaux-de-preuve.md` |
| #5 | Coûts ventilés (production, reprise, vérification, coordination, capitalisation, inconnu), réconciliés au budget, par dimension de jetons et par tâche | `docs/ventilation-couts-journaux-reels.md` |
| #6 | Composition de l'entrée de chaque appel (moteur, objectif, tâche, organisation, wiki, messages, code, historique, compétences), exacte ou estimée, avec l'écart déclaré/estimé | `docs/composition-entree.md` |
| #7 | Événements versionnés ; `operation.result` et `efficiency.decision` ; refus de vérification persistants ; séquence logique ; fin d'activation et opérations atomiques | `docs/evenements.md` |
| #8 | Mode d'observation `off` / `observe` / `on` par mécanisme, `off` par défaut ; recommandation, décision appliquée et résultat séparés | `docs/mode-observation.md` |
| #9 | « Valeur vérifiée » à trois niveaux, sans fusion des dimensions de preuve | `docs/valeur-verifiee-et-couts.md` |
| #10 | Aucun secret détecté dans le journal, la base, les runs ni le rapport | `docs/secrets-journal.md` |

## 2. Instrumenté mais non implémenté

- Les quatre mécanismes du mode d'observation (`routing`, `context`, `estimation`, `verification`) existent comme **noms** : aucun n'est implémenté, donc **`on` est refusé** à la création de la mission, et `observe` n'écrit rien tant qu'aucun recommandeur n'existe (seuls les tests en enregistrent un fictif).
- `recommendation.recorded` / `recommendation.outcome` : formats et projections prêts, aucun producteur en production.
- `efficiency.decision` copie les décisions des mécanismes existants sans estimer de gain ; les décisions de la boucle n'existent que dans les organisations qui s'en servent.
- Le temps d'une vérification embarquée est dans l'activation qui l'a lancée (dit, jamais ajouté aux appels).
- Ni compression, ni optimisation du contexte, ni routage appris, ni nouvelle stratégie : volontairement hors phase 1.

## 3. Garanties démontrées

- **Références expérimentales inchangées** (`test-references`) à chaque PR, y compris avec le journal de format 2.
- **Neutralité de l'instrumentation** : mêmes scénarios, graines et horloge logique en formats 1 et 2, et en `off` / `observe`, dans les quatre organisations : mêmes affectations, destinataires, recrutements, révisions, résultats, appels et jetons.
- **Atomicité et reprise** : fin d'activation et opérations dans une transaction ; interruption testée à ce point, sans perte ni doublon ; rejeu égal à la base.
- **Isolation d'un recommandeur** : copies en entrée et sortie, `SELECT` unique, connexion `query_only`, lecteur révoqué ; 11 tentatives d'écriture refusées ; deux mutations détectées.
- **Réussite brute ≠ preuve** : `findings.passed` brut, `findings.admissible` seul utilisable pour apprendre.
- **Journaux réels** : coûts relus sur les 19 journaux du banc (palier 0, 0 bis, 1, HIVE 0.3.71, SOLO 0.4.0) ; totaux égaux à `budget.spent`.
- **Compatibilité** : journaux de format 1 lus tels quels, jamais réécrits ; aucune migration de schéma (version 7).

## 4. Limites connues

- Pas encore de mesure d'économie réelle de jetons : les ventilations (#5, #6) disent **où** les jetons vont, pas ce qu'on peut en retirer. `efficiency.decision` ne chiffre aucun gain.
- Journaux du banc antérieurs à #7 : aucune opération, décisions relues par dérivation.
- Écart déclaré/estimé de la composition : un écart, pas une erreur ; un même volume n'implique pas des prompts identiques.
- Les clés de commande suivent la position physique du journal : elles diffèrent entre `off` et `observe` (analysé, sans conséquence : `docs/mode-observation.md`).
- Un recommandeur est du code de confiance du même processus (pas d'isolation contre un code hostile).
- Test instable connu : HIVE `test-final-check.mjs`, jamais désactivé ni assoupli (`docs/tests-instables.md`) ; une mission HIVE peut finir FAILED sous charge.
- Les mesures réelles reposent sur peu d'essais (un SOLO, un HIVE) : les écarts entre organisations ne sont pas des conclusions statistiques.

## 5. Issues complémentaires ouvertes (bloquantes ciblées)

- **#16 : routage appris sur les seules observations admissibles.** Bloque **l'activation** de tout routage appris (mécanisme `routing` en `on`, A5/A6) : `measures.observed().rawSuccessRate` est un taux brut descriptif qui ne doit jamais alimenter l'apprentissage (le taux des observations admissibles avec la version de la règle est exposé depuis 0.6.8 : `admissibleSuccessRate`, `rule` ; l'apprentissage lit `observations.counted = 1`, gardé par `test-learning-readers.mjs`). Ne bloque ni les mesures, ni la compression, ni l'optimisation du contexte, ni `observe`.
- **#18 : sauvegardes internes fidèles (secret du projet copié tel quel).** Bloque tout ce qui **partage, exporte ou synchronise** le dossier de données, ou change les chemins privés. Ne bloque pas les économies de jetons tant que rien ne sort du poste.

## 6. Cohérence documentaire

Matrice de conformité à jour (A17, A18 ; A2, A6, A11, A13 mentionnent leurs issues) ; chaque issue a son document ; suite de tests et typecheck verts sur `dev` au commit `660c1d8`. Les lignes A1 à A16 restent « partiel » par construction : la phase 1 instrumente et corrige, elle n'active rien.

## 7. Pour la phase suivante

Le préalable est atteint : on peut observer des recommandations sans les appliquer, sur des mesures de coûts et de composition fiables, avec des preuves admissibles distinguées. Les économies concrètes passeront par un premier mécanisme réellement implémenté en `observe` (candidat naturel : le contexte, dont la composition est déjà mesurée), puis mesuré contre `off` avant tout `on`. À traiter avant d'activer un routage appris : #16. Avant tout export du dossier de données : #18.
