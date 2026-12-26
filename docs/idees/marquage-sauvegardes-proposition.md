# Marquage du risque des sauvegardes internes (#18) — proposition

Statut : **proposition acceptée (25 décembre 2026) ; implémentée par une PR distincte (`core/backup-risk.mjs`, `adapters/agent.mjs`, `test-backup-risk.mjs`) : aucune migration, aucun schéma modifié, aucune interface ajoutée. Valeurs retenues à l'implémentation : taille maximale analysée 1 MiB (`MAX_BYTES`), six catégories (`CATEGORY_NAMES`), détecteur `myrmind-shapes` version 1. Le compteur dans l'état du stockage (§9) n'est pas implémenté : aucune interface adaptée n'existe.** Politique retenue par le mainteneur (24 décembre 2026) : conservation fidèle des sauvegardes nécessaires à l'annulation, dans un espace privé, avec marquage du risque et exclusion de tout export. Le chiffrement est une piste future non retenue ; la suppression automatique et la non-conservation ne sont pas retenues.

## 0. Ce que sont ces sauvegardes
Quand un agent remplace un fichier du projet, l'adaptateur en copie l'état **d'avant** dans `<dossier de données>/backup/<mission>/<activation>/<chemin relatif>` (dossiers `0700`, fichiers `0600`, `adapters/agent.mjs`). Elles permettent l'annulation. Aucun code du moteur ne les relit aujourd'hui : l'annulation est une restauration par une personne. Ce sont des copies **fidèles** : un secret présent dans le fichier d'origine y est présent tel quel. Ce sont aussi **les seules** sauvegardes de ce type : les copies de la base (`backups/*.sqlite`) sont une autre famille, hors de cette implémentation. **Cela ne signifie pas qu'elles sont sans risque** : leur protection est à considérer dans le bilan global de #18.

Le marquage est **une information de risque, pas une mesure de confinement** : il ne protège rien en lui-même.

## 1. Informations enregistrées
**Un seul index agrégé par activation** (une activation peut sauvegarder plusieurs fichiers). Aucun identifiant de fichier n'est introduit : l'index répond à « que faut-il savoir de cette activation ? », pas « que dit chaque fichier ? ». Contenu :
- `format`, `detector` (nom et version), `mission`, `activation` ;
- `finalised` : booléen, vrai seulement quand l'activation est terminée et que toutes ses copies ont été traitées (§3) ;
- `files` : nombre de copies traitées ; `incomplete` : nombre de copies **non analysables** (binaire, trop volumineuse, illisible, détecteur en échec) ;
- `indicators` : objet `catégorie → nombre d'occurrences` (par exemple `private-key-block`, `api-key-shape`, `jwt-shape`, `github-token-shape`, `aws-key-shape`, `credential-like-name`), vide si rien n'a été rencontré. Les catégories décrivent la **nature de l'indice**, jamais le secret.

**État présenté**, déduit de ces champs, jamais écrit à part ; **aucun état ne signifie « sauvegarde sûre »** :
| État présenté | Condition |
|---|---|
| `not-analysed` | **absence d'index** (copie antérieure, index absent ou perdu) : rien n'est écrit |
| `potential-secret-indicator` | `indicators` non vide, **quelles que soient** les autres valeurs : ce n'est pas une preuve qu'il s'agit d'un secret |
| `incomplete-or-failed` | `indicators` vide et (`incomplete` > 0 ou `finalised` faux) |
| `no-indicator` | `indicators` vide, `incomplete` = 0, `finalised` vrai : le détecteur n'a rien trouvé ; **ce n'est pas une preuve d'absence de secret** |
**Résultats mixtes** : un indicateur détecté n'est jamais masqué par une analyse partielle (état `potential-secret-indicator`), et une analyse incomplète n'est jamais masquée par un indicateur : `incomplete` > 0 ou `finalised` faux est **toujours affiché en complément** (« l'analyse est en outre incomplète »). Les deux informations restent des champs distincts de l'index ; le format ne gagne aucune autre notion.

Le chemin des copies n'est **pas** recopié : l'index est nommé par mission et activation, et le lien se fait par la position (`backup/<mission>/<activation>/…`).
**Jamais** : aucune valeur, aucun extrait, aucun préfixe ni suffixe, aucune **empreinte** d'un secret, aucun contenu de sauvegarde, aucun numéro de ligne, aucun nom de fichier.

## 2. Emplacement
Fichier **nouveau**, séparé des copies : `<dossier de données>/backup-risk/<mission>/<activation>.json`, un fichier par activation (une activation n'a qu'un écrivain, séquentiel : pas de course entre activations). Pas à l'intérieur de `backup/<mission>/<activation>/` : le contenu de cette arborescence est le **chemin du projet** (un fichier du projet nommé comme l'index entrerait en collision) et les copies ne doivent jamais être modifiées. `backup-risk` serait ajouté à la liste des chemins privés (`PRIVATE_PATHS`) ; la règle Git en liste blanche l'exclut déjà, comme tout nom non listé (test `test-private-export-guard.mjs`).

## 3. Cycle de vie
- **Création et mise à jour** : après **chaque** copie fidèle (jamais avant), l'index de l'activation est réécrit en entier, sur le contenu déjà en mémoire (`before`), avec `finalised: false`. Écriture atomique (fichier temporaire puis renommage), `0600`, dossier `0700` ; l'index n'est jamais modifié sur place.
- **Finalisation** : `finalised: true` est écrit **une seule fois**, à la fin de l'activation, une fois toutes ses copies traitées. Une interruption (arrêt, plantage, échec d'écriture) laisse donc un index à `finalised: false`, présenté « incomplet » : **un index n'est jamais présenté comme complet** tant que la fin de l'activation n'est pas constatée. Les indicateurs déjà trouvés restent visibles.
- **Priorité de la copie** : la copie fidèle est écrite et conservée **avant** toute analyse ; une erreur de l'analyse ou de l'écriture de l'index n'empêche, ne retarde ni ne modifie jamais une copie. L'échec est journalisé sans contenu ; l'absence ou l'inachèvement de l'index signifie « non analysée » ou « incomplète ».
- **Vie** : jamais modifié ni supprimé automatiquement ; supprimé seulement avec la sauvegarde qu'il décrit, sur décision d'une personne.
- Aucune migration, aucun changement du schéma SQLite ; `format: 1` dans chaque fichier.

## 4. Conditions de détection
Le détecteur est celui qui existe (`core/secrets.mjs` : formes de clés courantes ; `app/store.mjs` : `secretsIn`). Il est appliqué au **texte** (UTF-8) des fichiers jusqu'à une taille bornée ; un fichier binaire ou trop gros est `incomplete-or-failed`. Pas de nouveau détecteur dans cette proposition.

## 5. Faux positifs et faux négatifs
- **Faux positifs** (jeu d'essai, exemple de documentation, valeur factice) : le fichier est marqué à tort ; la conséquence est une information de risque en trop, sans effet sur la copie ni sur l'annulation.
- **Faux négatifs** (mot de passe sans forme reconnaissable, secret court, encodé, scindé en plusieurs fichiers, valeur jamais enregistrée) : le fichier n'est pas marqué. **L'absence de marquage n'est pas une preuve d'absence de secret** ; toute surface qui l'affiche le dit.
- Limite connue du détecteur (déjà documentée) : un secret sans forme reconnaissable que personne n'a enregistré et qui n'est pas dans l'environnement n'est pas vu.

## 6. Conséquences sur l'annulation
Aucune : l'index n'est lu par aucun chemin de restauration ; il ne bloque, n'expurge, ne chiffre ni ne retarde rien. Une restauration restitue la copie fidèle, secret compris, comme aujourd'hui.

## 7. Compatibilité avec l'existant
- Les sauvegardes existantes ne sont **ni modifiées, ni supprimées, ni déplacées**.
- **Pas d'analyse rétroactive** des sauvegardes existantes (décision du 25 décembre) : leur état reste `not-analysed`. Aucune commande de ce type n'est proposée ici.
- Une version antérieure qui ignore `backup-risk/` continue de fonctionner (dossier additif).

## 8. Où le marquage est montré
Un **avertissement discret** dans une interface de gestion des sauvegardes **seulement si une interface adaptée existe** ; aujourd'hui l'état du stockage n'expose que « Back up now » et la liste des copies de la base, qui ne concernent pas ces copies de fichiers : **aucune interface de gestion n'est créée pour cet index**, et tant qu'aucune n'existe l'index n'est pas affiché (il reste lisible dans le dossier privé). Formule : « certaines copies de fichiers contiennent peut-être un secret ; le marquage n'est pas une garantie, l'absence de marquage non plus ». Aucune interruption systématique, aucun blocage de l'annulation. Rien n'est ajouté aux exports. Aucun nom de fichier marqué n'est écrit dans un journal partagé ni un rapport.

## 9. Risques de duplication de données sensibles
- L'index ne contient ni valeur ni empreinte ; il contient des **chemins** (`.env`, `credentials.json`) qui peuvent déjà révéler l'existence d'un secret : il est donc privé au même titre que `backup/`.
- Journaux, base, rapports : l'index n'y est pas recopié ; seul un **compteur** apparaît dans l'état du stockage.
- Test de non-duplication : valeur sentinelle dans un fichier remplacé → absente de l'index, du journal, de la base, des runs et du rapport.

## 10. Tests prévus (données factices, sentinelles uniquement)
Marquage d'une copie contenant chacune des catégories ; **activation à plusieurs fichiers** (un indicateur + un non analysable + un sans indicateur : indicateur et incomplétude tous deux présentés) ; interruption entre deux copies (`finalised: false`, jamais « complet ») ; échec d'écriture de l'index sans effet sur la copie ; `no-indicator` pour un texte ordinaire (sans que le texte de l'interface le présente comme sûr) ; fichier binaire et fichier trop gros `incomplete-or-failed` ; échec d'écriture de l'index : la copie existe et l'annulation (lecture de la copie) est intacte ; index absent = `not-analysed` ; aucun texte ni code n'emploie un état « sûr » ; modes `0600`/`0700` ; sauvegardes existantes inchangées octet pour octet ; le marquage n'est lu par aucun chemin de restauration ; l'index est hors de toute sélection partageable (réutilise le test de garde d'export) ; sentinelle absente de tout ce qui n'est pas la copie ; idempotence si l'activation est rejouée.

## 11. Décisions demandées
Emplacement `backup-risk/` (accepté sous réserve d'être privé et exclu du partage : garanti par la liste blanche et testé) ; liste des catégories d'indices ; seuil de taille des fichiers analysés ; emplacement de l'avertissement (seulement si une interface adaptée existe). Le chiffrement et toute politique de non-conservation restent hors décision.

## 11. Étendue exacte de ce qui est couvert (implémentation)
- **Couvert** : les copies fidèles écrites par `apply()` de l'adaptateur d'agent (`adapters/agent.mjs`) quand une livraison de fichiers **remplace** un fichier existant dont le contenu change. Ce chemin est construit à un seul endroit (`app/mission.mjs`, `createAgentAdapter` avec `backup` et `backupRisk`) : toute mission qui livre des fichiers par ce moteur est concernée, quelle que soit l'organisation (SOLO, DELEGATION, TEAM, HIVE), car elles passent par ce même adaptateur. Cette phrase décrit le code lu, pas une vérification mission par mission de chaque organisation.
- **Non couvert** : (1) les sauvegardes faites **avant** ce changement (jamais lues, jamais modifiées, aucun marquage rétroactif : test) ; (2) un fichier **créé** (il n'a pas de contenu antérieur, donc pas de copie ni d'index) ; (3) les sauvegardes de bases `backups/*.sqlite`, volontairement hors périmètre ; (4) toute modification de fichier qui ne passe pas par `apply()` : aucune copie n'est écrite par ce moteur, donc aucun marquage ; si un client natif modifie les fichiers de lui-même, ce chemin n'est ni sauvegardé ni marqué ici (non vérifié client par client) ; (5) un fichier de plus de 1 MiB, binaire ou non valide en UTF-8 : copié fidèlement, compté « non analysé » ; (6) une ligne de plus de 2000 caractères : la catégorie « nom évocateur » ne l'examine pas et le fichier compte comme analysé **incomplètement**.
- **Politiques Git** : `backup-risk` est dans `PRIVATE_PATHS`. Avec `share` (liste blanche) et `private` (`*`), il n'est pas indexable, y compris dans un projet configuré avant ce changement, dont le fichier de règles n'est pas réécrit (test). Avec la politique `none`, ou un `.gitignore` écrit à la main, aucune règle de MYRMIND ne l'exclut : le rapport d'exposition le signale, il ne le cache pas. Aucun fichier déjà suivi par Git n'est modifié.
- **Index** : un index absent est « non analysé » ; un index tronqué, illisible ou structurellement invalide est « incomplet ou échoué », jamais « aucun indice ». Le rejeu d'une activation continue l'index existant, sans le finaliser à lui seul ; un ancien indice n'est jamais masqué. Paramètres initiaux (1 MiB, 2000 caractères par ligne, bornes des expressions) : choix d'implémentation, **non calibrés scientifiquement**.
- **Coût mesuré** (test) : douze entrées synthétiques défavorables de 1 MiB, chacune analysée en moins de 5 s ; l'expression non bornée précédente a pris 157 s sur la première (contrôle négatif).
- **Mesures de coût d'un fichier (relevées après l'intégration, 0.6.3)** : 22 entrées défavorables de 1 MiB (« token », « token= » sans valeur, « password: » ligne par ligne, « sk- », « eyJ », « eyJ » suivi de 400 caractères sans point, « -----BEGIN », « AKIA », « ghp_ », une seule ligne de 1 MiB, lignes de 1 999 caractères, sauts de ligne seuls, etc.), plus l'UTF-8 invalide, l'octet nul et 1 MiB + 1 octet (refusés sans lecture). Conditions : Node 22.22.1 sur un seul fil, `analyse()` appelée seule sur un `Buffer` en mémoire (sans disque, sans moteur), une mesure par entrée, la suite complète tournant en parallèle sur la même machine pour la première série (bruitée) puis seule pour la seconde ; machine de développement unique (Intel Core Ultra 7 165H, Linux), pas de répétition statistique. Résultat : **toutes les entrées sous 140 ms, sauf 1 MiB de « eyJ » répété**, pire cas mesuré, **884 ms** (série bruitée) puis **486 ms** (machine au repos). Ce pire cas est borné : les expressions ont toutes des répétitions bornées, et le coût croît linéairement avec la taille (chaque position de départ coûte au plus quelques centaines de caractères) ; il n'est pas un plafond démontré. Pire cas accepté par l'utilisateur ; aucune optimisation prévue, aucun ticket pour ce seul point.
- **Limite : par fichier.** Un fichier de plus de 1 MiB, binaire ou d'UTF-8 invalide n'est pas lu (compté comme non analysé) ; une ligne de plus de 2 000 caractères n'est pas examinée pour la catégorie « nom évoquant un secret » (le fichier compte comme analysé incomplètement) ; les cinq autres catégories s'appliquent à tout le texte.
- **Limite : analyse synchrone.** `analyse()` s'exécute de façon synchrone dans `apply()`, sur le fil du moteur : pendant l'analyse d'un fichier, ce fil ne fait rien d'autre.
- **Limite : coût cumulé.** Les mesures portent sur **un** fichier de 1 MiB au plus. Le coût d'une activation est la somme de ses fichiers : il n'est ni plafonné ni mesuré au total, et aucun budget global n'existe (un grand nombre de fichiers de 1 MiB, remplacés dans une même activation, serait analysé fichier après fichier, de façon synchrone). À reprendre si une mesure en conditions réelles le justifie.
- **Limite : politiques Git personnalisées.** Un `.gitignore` écrit à la main, ou la politique `none`, n'est jamais modifié : ce que ces règles excluent ou non reste de la responsabilité de l'utilisateur ; MYRMIND ne fait que le signaler dans le rapport d'exposition.
