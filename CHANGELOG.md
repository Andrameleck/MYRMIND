# Changelog

Convention de version : `AGENTS.md`. Les versions intermédiaires n'ont ni tag ni release.

## 0.5.7
- HIVE, revue de la patience (#37) : une pause ou un arrêt interrompt maintenant une attente sans appel en cours (avant : la mission attendait jusqu'à 20 minutes puis se clôturait, une pause pouvait la clore en `FAILED`) ; un signal déjà déclenché n'appelle aucun modèle. Le blocage structurel exige trois époques consécutives sans action possible, sans être raccourci par la chance déjà dépensée. La suspension pour inactivité est consignée dans le journal (événement `plan.noted`, `kind: suspended`, déjà connu des versions précédentes : aucun schéma ni migration) et lisible à la réouverture (`suspended`) ; la cause `structural` remonte dans le résultat de l'application.

## 0.5.6
- HIVE : la patience du runtime se mesure en occasions d'agir (époques de 30 s) et non en tours de boucle. La politique donne la probabilité qu'un agent agisse à l'époque (réceptivité, utilités, repos comme candidat) ; le runtime attend l'époque suivante, interruptible, jusqu'à un risque résiduel de 1 % par période d'inactivité ou 20 minutes. Une mission sans action possible est close avec la cause `structural` ; une inactivité qui épuise la patience suspend la mission (`SUSPENDED`, cause `inactivity`), reprenable sans perte. Seuils, stimuli, dépôt, évaporation, diffusion, recrutement et définition des époques sont inchangés. SOLO, DELEGATION et TEAM gardent leur attente historique (#37).

## 0.5.5
- Transmission différentielle : un fichier que la sélection du contexte n'a fait qu'inventorier (code retiré d'une réponse) n'est plus enregistré comme transmis ; une lecture qui redonne le code l'enregistre (#56). Sans effet avec les fournisseurs actuels, qui ne déclarent pas la conservation du contexte ; `differential` reste éteint par défaut.

## 0.5.4
- Transmission différentielle des fichiers (ADAPTIVE, `differential`), éteinte par défaut : `observe` mesure ce qui serait évitable, `on` n'agit que sur une réparation dont la conservation de la conversation est confirmée (#30). Les fournisseurs réels actuels ne la déclarent pas : aucun effet ni économie à ce jour.

## 0.5.3
- Déplacer les données copie tout le dossier (conversations, wiki, pièces jointes, dossiers de travail, sauvegardes) et le vérifie fichier par fichier ; la suppression de l'ancien dossier est désactivée (#45).
- Un déplacement exige une copie fidèle ; la reprise d'une ancienne version déclare ce qui diffère. Un déplacement est refusé tant qu'une mission ou une opération travaille sur les données.

## 0.5.2
- Un historique de conversations illisible reste en place, sans aucune écriture ni mission, jusqu'à votre décision (#39).
- Une configuration de projet illisible arrête la mission au lieu d'être ignorée avec ses plafonds ; elle n'est remplacée que sur demande explicite.
- La restauration d'une sauvegarde se fait en une transaction SQLite (compatible WAL) et est refusée tant qu'une tâche est réservée. Une base illisible n'est jamais remplacée : la base restaurée est écrite à côté.

## 0.5.1
Première version numérotée après le jalon 0.5.0 (aucun paquet 0.5.0 n'a été construit).
- ADAPTIVE phase 1 : mesure, intégrité des données, mode d'observation (schéma de base 7, migration avec sauvegarde).
- Ordre stable des blocs du contexte (mécanisme `context`, désactivé par défaut) (#28).
- Sélection du code selon l'action (mécanisme `selection`, désactivé par défaut) (#29).
- Attente maximale bornée de l'adaptateur ; horloge injectable et tests HIVE reproductibles (#35).
- Livraison : commit et version des skills inscrits dans le paquet, contrôle de cohérence des versions.

## 0.4.1
Extension et réglages nommés MYRMIND (identifiant technique `andrameleck.curia` conservé).
