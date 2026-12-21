# Changelog

Convention de version : `AGENTS.md`. Les versions intermédiaires n'ont ni tag ni release.

## 0.5.2
- Un historique de conversations illisible est mis de côté et signalé, au lieu d'être écrasé (#39).
- Une configuration de projet illisible arrête la mission au lieu d'être ignorée avec ses plafonds.
- La restauration d'une sauvegarde de base ne peut plus la laisser à moitié copiée.

## 0.5.1
Première version numérotée après le jalon 0.5.0 (aucun paquet 0.5.0 n'a été construit).
- ADAPTIVE phase 1 : mesure, intégrité des données, mode d'observation (schéma de base 7, migration avec sauvegarde).
- Ordre stable des blocs du contexte (mécanisme `context`, désactivé par défaut) (#28).
- Sélection du code selon l'action (mécanisme `selection`, désactivé par défaut) (#29).
- Attente maximale bornée de l'adaptateur ; horloge injectable et tests HIVE reproductibles (#35).
- Livraison : commit et version des skills inscrits dans le paquet, contrôle de cohérence des versions.

## 0.4.1
Extension et réglages nommés MYRMIND (identifiant technique `andrameleck.curia` conservé).
