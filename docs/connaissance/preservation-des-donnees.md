# Préservation des données : protections et limites

Statut : à jour (2026-12-21). Sources : #39, #45, PR #44 et #46 ; `app/conversations.mjs`, `app/store.mjs`, `app/activity.mjs`, `core/migrate.mjs`. Règles : `AGENTS.md`.

## Protections
- Historique de conversations illisible : laissé en place, écritures et nouvelles missions arrêtées jusqu'à une décision.
- Configuration de projet endommagée : jamais remplacée sans décision explicite.
- Restauration : une transaction SQLite ; base illisible jamais remplacée (restaurée à côté, échange manuel tout fermé).
- Déplacement : copie fidèle vérifiée ou rien, base en dernier, original conservé, suppression désactivée dans le moteur.
- Reprise d'une ancienne version : ce qui est déjà en mémoire l'emporte, les différences sont déclarées.
- Missions et opérations partagent `activity.lock` ; un déplacement l'exige seul.

## Limites connues (non démontré ou non couvert)
- Résistance aux coupures de courant, arrêt pendant un COMMIT, disque plein.
- La restauration ne détecte une mission que par une tâche réservée.
- Un éditeur, un autre programme ou une ancienne version de MYRMIND ne prennent pas `activity.lock`.
- Avertissement et bouton « Start a new history » non testés à l'écran.
- macOS et Windows : seule la CI, plus courte.
- Déplacement : droits et dates des fichiers non comparés ; revenir à un emplacement qui a gardé son ancienne base est refusé.
