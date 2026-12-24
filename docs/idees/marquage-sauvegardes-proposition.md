# Marquage du risque des sauvegardes internes (#18) — proposition

Statut : **proposition, à valider. Aucun schéma modifié, aucune implémentation.** Politique retenue par le mainteneur (24 décembre 2026) : conservation fidèle des sauvegardes nécessaires à l'annulation, dans un espace privé, avec marquage du risque et exclusion de tout export. Le chiffrement est une piste future non retenue ; la suppression automatique et la non-conservation ne sont pas retenues.

## 0. Ce que sont ces sauvegardes
Quand un agent remplace un fichier du projet, l'adaptateur en copie l'état **d'avant** dans `<dossier de données>/backup/<mission>/<activation>/<chemin relatif>` (dossiers `0700`, fichiers `0600`, `adapters/agent.mjs`). Elles permettent l'annulation. Aucun code du moteur ne les relit aujourd'hui : l'annulation est une restauration par une personne. Ce sont des copies **fidèles** : un secret présent dans le fichier d'origine y est présent tel quel. Ce sont aussi **les seules** sauvegardes de ce type : les copies de la base (`backups/*.sqlite`) sont une autre famille, hors du périmètre de cette proposition.

Le marquage est **une information de risque, pas une mesure de confinement** : il ne protège rien en lui-même.

## 1. Informations enregistrées
Par copie sauvegardée, une ligne d'index :
- `format` (entier), `detector` (nom et version du détecteur), `mission`, `activation`, `path` (chemin relatif **dans le projet**, tel qu'il figure déjà dans l'arborescence de la sauvegarde), `bytes` de la copie ;
- `scanned` : `true` si le détecteur a été appliqué, `false` sinon (échec, fichier binaire ou trop volumineux) ;
- `classes` : liste de classes de détection touchées (`private-key-block`, `api-key-shape`, `jwt-shape`, `github-token-shape`, `aws-key-shape`, `env-assignment-credential-name`), avec un **nombre** d'occurrences ; au plus, des numéros de ligne.
**Jamais** : la valeur, un extrait, un préfixe ou un suffixe de la valeur, **ni empreinte (hash) de la valeur** (une empreinte d'un secret court permet de le retrouver par essai et de le relier à d'autres copies), ni contexte autour de la ligne.
Absence de ligne = « non analysée » (copie antérieure, index perdu), **jamais** « sans risque ».

## 2. Emplacement
Fichier **nouveau**, séparé des copies : `<dossier de données>/backup-risk/<mission>/<activation>.json`, un fichier par activation (pas de lecture-modification-écriture partagée, donc pas de course entre activations). Pas à l'intérieur de `backup/<mission>/<activation>/` : le contenu de cette arborescence est le **chemin du projet** (un fichier du projet nommé comme l'index entrerait en collision) et les copies ne doivent jamais être modifiées. `backup-risk` serait ajouté à la liste des chemins privés (`PRIVATE_PATHS`) ; la règle Git en liste blanche l'exclut déjà, comme tout nom non listé (test `test-private-export-guard.mjs`).

## 3. Cycle de vie
- **Création** : à l'instant de la copie, sur le contenu déjà en mémoire (`before`), après l'écriture de la copie. Écriture atomique (fichier temporaire puis renommage), `0600`, dossier `0700`.
- **Échec** : si l'index ne peut pas être écrit, la copie **reste** (la capacité d'annulation prime) ; l'échec est journalisé sans contenu ; l'absence d'index signifie « non analysée ».
- **Vie** : jamais modifié ni supprimé automatiquement ; supprimé seulement avec la sauvegarde qu'il décrit, sur décision d'une personne.
- Aucune migration, aucun changement du schéma SQLite ; `format: 1` dans chaque fichier.

## 4. Conditions de détection
Le détecteur est celui qui existe (`core/secrets.mjs` : formes de clés courantes ; `app/store.mjs` : `secretsIn`). Il est appliqué au **texte** (UTF-8) des fichiers jusqu'à une taille bornée ; un fichier binaire ou trop gros est `scanned: false`. Pas de nouveau détecteur dans cette proposition.

## 5. Faux positifs et faux négatifs
- **Faux positifs** (jeu d'essai, exemple de documentation, valeur factice) : le fichier est marqué à tort ; la conséquence est une information de risque en trop, sans effet sur la copie ni sur l'annulation.
- **Faux négatifs** (mot de passe sans forme reconnaissable, secret court, encodé, scindé en plusieurs fichiers, valeur jamais enregistrée) : le fichier n'est pas marqué. **L'absence de marquage n'est pas une preuve d'absence de secret** ; toute surface qui l'affiche le dit.
- Limite connue du détecteur (déjà documentée) : un secret sans forme reconnaissable que personne n'a enregistré et qui n'est pas dans l'environnement n'est pas vu.

## 6. Conséquences sur l'annulation
Aucune : l'index n'est lu par aucun chemin de restauration ; il ne bloque, n'expurge, ne chiffre ni ne retarde rien. Une restauration restitue la copie fidèle, secret compris, comme aujourd'hui.

## 7. Compatibilité avec l'existant
- Les sauvegardes existantes ne sont **ni modifiées, ni supprimées, ni déplacées**.
- Pas d'analyse rétroactive automatique. Une **commande explicite**, lue seule sur les copies existantes et écrivant seulement dans `backup-risk/`, pourrait être ajoutée plus tard, sur décision.
- Une version antérieure qui ignore `backup-risk/` continue de fonctionner (dossier additif).

## 8. Où le marquage est montré
Proposé : l'état du stockage (`storageStatus`) donne le nombre de copies marquées et la formule « le marquage n'est pas une garantie ; l'absence de marquage non plus ». Rien n'est ajouté aux exports (qui n'incluent pas `backup/`). Aucun nom de fichier marqué n'est écrit dans un journal partagé ni un rapport.

## 9. Risques de duplication de données sensibles
- L'index ne contient ni valeur ni empreinte ; il contient des **chemins** (`.env`, `credentials.json`) qui peuvent déjà révéler l'existence d'un secret : il est donc privé au même titre que `backup/`.
- Journaux, base, rapports : l'index n'y est pas recopié ; seul un **compteur** apparaît dans l'état du stockage.
- Test de non-duplication : valeur sentinelle dans un fichier remplacé → absente de l'index, du journal, de la base, des runs et du rapport.

## 10. Tests prévus (données factices, sentinelles uniquement)
Marquage d'une copie contenant chacune des classes ; absence de marquage d'un texte ordinaire ; fichier binaire et fichier trop gros `scanned: false` ; échec d'écriture de l'index : la copie existe et l'annulation (lecture de la copie) est intacte ; index absent = non analysée ; modes `0600`/`0700` ; sauvegardes existantes inchangées octet pour octet ; le marquage n'est lu par aucun chemin de restauration ; l'index est hors de toute sélection partageable (réutilise le test de garde d'export) ; sentinelle absente de tout ce qui n'est pas la copie ; idempotence si l'activation est rejouée.

## 11. Décisions demandées
Emplacement `backup-risk/` ; liste des classes de détection nommées ; affichage dans l'état du stockage ; analyse rétroactive explicite (oui/non, plus tard) ; seuil de taille des fichiers analysés. Le chiffrement et toute politique de non-conservation restent hors décision.
