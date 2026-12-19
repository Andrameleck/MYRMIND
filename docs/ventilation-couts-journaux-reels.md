# Ventilation des coûts sur les journaux réels (issue #5)

Lecture seule des journaux de `MYRMIND-BENCH/results` (palier 0, palier 0 bis, palier 1, essai HIVE 0.3.71, essai SOLO 0.4.0). Aucun appel, aucune donnée modifiée : `scripts/costs-from-journals.mjs <dossier results>` relit chaque `events-*.jsonl` avec le `report()` actuel et le compare au `result-*.json` historique.

## Résultat

| Campagne / essai | Mode | Statut | Appels | Production | Reprises | Vérification | Coordination | Pondéré (budget interne) | Historique (`budget.spent`) | Écart |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| essai HIVE 0.3.71 | hive | SUCCESS | 6 | 2 / 20 044 | — | 2 / 11 942 | 2 / 27 964 | 59 950.6 | 59950.6 | 0.0 |
| essai SOLO 0.4.0 | agent | WAITING_USER | 1 | 1 / 77 679 | — | — | — | 77 679 | 77679 | 0 |
| palier0, tentative 0 (erreur de configuration) · agent | agent | FAILED | 0 | — | — | — | — | 0 | 0 | 0 |
| palier0, tentative 0 (erreur de configuration) · hive | — | pas de résultat | 0 | — | — | — | — | 0 | — | n/a |
| palier0, tentative 0 (erreur de configuration) · squad | — | pas de résultat | 0 | — | — | — | — | 0 | — | n/a |
| palier0, tentative 0 (erreur de configuration) · subagents | — | pas de résultat | 0 | — | — | — | — | 0 | — | n/a |
| palier0 | agent | WAITING_USER | 1 | 1 / 22 886 | — | — | — | 22 886 | 22886 | 0 |
| palier0 | hive | FAILED | 1 | — | — | — | 1 / 15 460 | 15 460 | 15460 | 0 |
| palier0 | squad | FAILED | 1 | — | — | — | 1 / 16 633 | 16 633 | 16633 | 0 |
| palier0 | subagents | FAILED | 1 | — | — | — | 1 / 15 480 | 15 480 | 15480 | 0 |
| palier0bis | agent | WAITING_USER | 1 | 1 / 22 797 | — | — | — | 22 797 | 22797 | 0 |
| palier0bis | hive | SUCCESS | 7 | 4 / 24 511 | — | 1 / 18 138 | 2 / 31 906 | 74 555 | 74555 | 0 |
| palier0bis | squad | SUCCESS | 3 | 1 / 24 139 | — | 1 / 17 935 | 1 / 16 484 | 58 558 | 58558 | 0 |
| palier0bis | subagents | SUCCESS | 3 | 1 / 24 438 | — | 1 / 14 173 | 1 / 15 596 | 54 207.2 | 54207.2 | 0.0 |
| palier1 | agent | WAITING_USER | 1 | 1 / 57 082 | — | — | — | 57 082 | 57082 | 0 |
| palier1 | hive | FAILED | 10 | 1 / 62 490 | 2 / 79 763 | 3 / 88 254 | 4 / 108 558 | 339 065.4 | 339065.4 | 0.0 |
| palier1 | squad | PARTIAL | 19 | 2 / 95 593 | 4 / 131 709 | 6 / 166 809 | 7 / 164 245 | 558 355.8 | 558355.8 | 0.0 |
| palier1 | subagents | BUDGET_EXHAUSTED | 31 | 7 / 242 034 | 6 / 163 651 | 13 / 274 609 | 5 / 92 486 | 772 780.2 | 772780.2 | 0.0 |

Les chiffres « catégorie » sont `appels / jetons pondérés`. La pondération est celle du moteur (`myrmind-weights-1` : entrée 1, sortie 5, lecture de cache 0,1, écriture de cache 1) ; c'est un indicateur de budget interne, pas une mesure physique.

- **Totaux.** Pour les 16 journaux qui ont un rapport historique, le total pondéré relu est égal à `budget.spent` (écart nul à 1e-6), et les jetons mesurés par encodage (entrée, sortie, raisonnement, lectures et écritures de cache) sont identiques à ceux du rapport de l'époque.
- **Partition.** Pour chacun, `costReconciliation` est vrai : chaque appel est dans une catégorie et les catégories somment au total, appels, jetons pondérés et chaque dimension de jetons séparément.
- **Échecs et interruptions conservés.** FAILED, PARTIAL, BUDGET_EXHAUSTED, WAITING_USER et les quatre tentatives 0 (erreur de configuration, zéro appel, dont trois sans résultat historique) figurent dans le tableau. Aucun n'est écarté.
- **Mesures manquantes.** Aucun de ces journaux n'a de mesure manquante : l'inconnu n'y est pas exercé. Il l'est par un test sur journal fabriqué (`test-costs.mjs`).
- **Reprises.** Seul le palier 1 en contient (HIVE 2, TEAM 4, DELEGATION 6) : les reprises y coûtent de 21 % à 24 % du total (23,5 %, 23,6 % et 21,2 %) mesuré, ce qui n'était pas lisible dans l'ancien rapport (où `produce`, `explore` et `repair` étaient un seul bloc « cognitive »).
- **Compatibilité.** Les 19 journaux sont lisibles par le rapport actuel. Limite : les journaux ne disent pas l'origine (environnement ou produit) d'une reprise ; elle se lit dans les observations (#3), absentes des journaux les plus anciens.
- **Hors périmètre.** Les rapports ne contiennent pas de coût monétaire (accès par abonnement) : `unpricedCalls` égale le nombre d'appels.
