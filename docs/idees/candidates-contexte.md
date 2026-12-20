# Idées : optimisations du contexte (issues de l'audit)

**Statut des idées au 20 décembre 2026.** Source : [audit du contexte](../audit-contexte-phase-2.md).

| Idée | Statut | Où |
|---|---|---|
| Ordre stable des blocs (préfixe commun, cache) | **retenue, implémentée** | issue #28, [connaissance](../connaissance/ordre-des-blocs-du-contexte.md) |
| Code à la demande pour `reply`, `split`, `steer`, `decide` (besoins informationnels de l'action) | **retenue** | issue #29 |
| Transmission différentielle des fichiers inchangés entre révisions | **retenue, après #29, sous condition de continuité du contexte** | issue #30 |
| Validation comparative `off` / `observe` / `on` | **retenue** | issue #31 |
| Liste des fichiers bornée par pertinence | ouverte (gain négligeable sur de petits projets, proportionnel au dépôt) | à reconsidérer sur un gros dépôt |
| Catalogue de compétences à la demande | ouverte (faible : 170 caractères mesurés) | — |
| Déduplication exacte des messages et assertions | **écartée** : aucun doublon mesuré (33/33, 14/14, 9/9 assertions distinctes ; ~700 jetons de messages en tout). À reproposer seulement si un journal montre des doublons. | — |
| Compression extractive ou synthèse cognitive du wiki | **écartée** : un appel de synthèse coûte ≈ 10 000 jetons fixes du client, plus que le gain maximal (wiki = 3 à 12 % de l'entrée, déjà plafonné). Les garde-fous d'ADAPTIVE (ne pas compresser droits, critères, unités, contradictions) s'ajoutent. | — |
| Réduire le nombre d'appels (stratégies) | ouverte : chaque appel évité ≈ 10 000 jetons fixes ; touche aux stratégies, donc attend le mode `observe` | — |
| Réduire le contexte propre du client | **hors de portée** : déjà réduit par les options de l'adaptateur ; le reste appartient au client | — |
