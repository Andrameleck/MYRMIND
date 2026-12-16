# Protocoles d'expérimentation

16 décembre 2026. Préparation : rien n'a été exécuté avec un modèle réel.

## Règles communes

- Mêmes missions, critères, outils, ressources, budgets et état initial du wiki pour toutes les conditions.
- Un seul facteur varie par protocole ; les autres sont fixés et journalisés.
- Graines ou répétitions appariées, ordre des conditions tiré au sort.
- Échecs, interruptions et dépassements comptés. Coût par succès sur toutes les tentatives.
- Critères et métrique principale écrits avant l'exécution ; qualité jugée par des tests cachés.
- Version des modèles, de la politique de routage, du code et des prompts enregistrée.

| Protocole | Facteur étudié | Fixé | Mesures principales |
|---|---|---|---|
| P1 Organisation | les quatre modes | `routing: fixed`, wiki au même état, même politique de session, même plafond d'appels | succès sur preuve, coût par succès, durée, coordination |
| P2 Mémoire | wiki absent, froid, mûr, avec notes périmées | un seul mode à la fois, `routing: fixed` | erreurs répétées, contexte lu, coût d'entretien, erreurs propagées |
| P3 Routage | `fixed`, `first`, `multi`, `adaptive` | un seul mode, wiki au même état | succès, coût, latence, choix et rejets |
| P4 Interactions | plan factoriel fractionnaire sur organisation × mémoire × routage | tout le reste | effets croisés, après P1 à P3 |

## Précautions

- **Mémoire** : les trajectoires sont séparées ; aucune solution d'une tâche de test n'entre dans le wiki d'une autre condition.
- **Routage adaptatif** : apprentissage sur des missions distinctes des missions de mesure.
- **Organisation** : ne pas lancer P1 tant que les contrats de SOLO et DELEGATION ne sont pas complets.
- **Simulateur** : il montre le coût d'un mécanisme et l'effet à partir duquel il serait remboursé ; il ne mesure aucun effet.
