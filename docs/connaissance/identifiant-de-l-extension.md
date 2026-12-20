# Identifiant de l'extension : `andrameleck.curia`

**Statut :** à jour · **Vérifié :** 2026-12-20 · **Sources :** commit 29764ed, `vscode/package.json`, `scripts/ci/test-rename.mjs`, `docs/inventaire-donnees-internes.md`.

## État

Le produit s'appelle MYRMIND (nom affiché, commandes, réglages `myrmind.*`), mais l'**identifiant technique** reste `Andrameleck.curia` (`name: "curia"`, `publisher: "Andrameleck"`). C'est un choix, pas un oubli : le commit 29764ed l'a posé pour qu'une publication reste une **mise à jour** des installations existantes. Le test `test-rename.mjs` l'impose.

## Ce que changer l'identifiant casserait

L'identifiant `publisher.name` est la clé sous laquelle VS Code range tout ce qui appartient à l'extension :

| Élément | Conséquence d'un nouvel identifiant |
|---|---|
| Installation | VS Code verrait une **autre** extension : l'ancienne resterait installée à côté, avec ses commandes en double, jusqu'à désinstallation manuelle |
| Stockage global (`globalStorage/andrameleck.curia`, 129 Mo ici : moteur embarqué, réglages, quotas, profils) | Un nouveau dossier, vide : le moteur embarqué et les profils seraient reconstruits ou perdus |
| `workspaceState` (historique du panneau par projet) | Perdu : il est lié à l'identifiant |
| Secrets de VS Code (`SecretStorage`) | Perdus : ils sont liés à l'identifiant |
| Marketplace | Une fiche distincte : les installations existantes ne recevraient jamais la mise à jour |

Les réglages `myrmind.*` et l'ancien `curia.*` (lu en repli) ne dépendent pas de l'identifiant ; les données du moteur hors VS Code (`~/.config/myrmind`, copiées de `~/.config/curia` sans rien supprimer) non plus.

## Décision

**Ne pas le modifier.** Un changement exigerait : une migration explicite du stockage global, de `workspaceState` et des secrets (VS Code n'en fournit pas entre identifiants), la désinstallation guidée de l'ancienne extension, et une décision sur la fiche Marketplace. Rien de cela n'est justifié par un nom technique que l'utilisateur ne voit pas. À rouvrir seulement si la fiche Marketplace est créée de zéro, ce qui n'est pas le cas des installations actuelles.
