# Secrets et journal (issue #10)

## Constat
Avant cette issue, aucun test ne parcourait le journal d'une mission avec un secret planté, et un test préliminaire (`scripts/ci/test-secrets.mjs`) a montré des **fuites réelles** : un secret écrit par un modèle (résumé, leçon, motif de revue, titre de tâche), imprimé par une commande de vérification, présent dans le message d'erreur d'un fournisseur, ou donné par la personne (objectif, commande de test, note de refus) se retrouvait dans les événements, la base SQLite, les fichiers `runs/*/act-N-answer.txt`, le rapport et les événements affichés pendant l'exécution. Seuls les champs de configuration (`writeConfig`) et l'export du wiki étaient protégés.

## Ce qui est fait
`core/secrets.mjs` masque par **valeur** (jamais par nom de champ : les événements portent des champs structurels `token` ou `key` qui ne sont pas des identifiants) :
- les formes courantes d'identifiants (`sk-…`, JWT, `ghp_…`, `AKIA…`, `Bearer …`, clés privées, y compris tronquées) ;
- la valeur de toute variable d'environnement dont le **nom** désigne un identifiant (`*_KEY`, `*SECRET*`, `*PASSWORD*`, `AUTH_*`, `*TOKEN`…), si elle fait au moins 12 caractères, sans espace, et n'est pas un chemin ;
- les valeurs **enregistrées** par le code qui lit une clé (`registerSecret`, appelé par le backend OpenAI quelle que soit la variable).

Points d'application :
- `core/engine.mjs` : la charge utile d'une commande est expurgée **avant** les gestionnaires, le hash de commande et les événements ; les événements produits le sont encore (un message d'erreur peut porter un secret que la charge n'avait pas). Tout ce que le journal, ses projections et leurs rejeux voient est donc expurgé ;
- `app/mission.mjs` : les fichiers `runs/…`, les événements montrés pendant l'exécution (`onEvent`) et la raison d'arrêt retournée.

## Tests
`scripts/ci/test-secrets.mjs` plante de fausses clés (dans l'environnement, dans un fichier du projet, dans ce que dit un modèle, imprime une commande, contient une erreur, donne la personne) et vérifie qu'elles n'apparaissent ni dans les événements, ni dans le rapport, ni dans les événements affichés, ni dans aucun fichier du dossier de données ; dans les quatre modes. Un test vérifie que le balayage n'est pas aveugle (il trouve un secret planté), un autre le comportement du masquage (valeurs courtes, chemins, champs structurels, idempotence).

## Limites
- Un secret **sans forme reconnaissable**, absent de l'environnement et non enregistré ne peut pas être détecté : c'est la limite du détecteur.
- Le masquage est irréversible : un événement expurgé ne peut plus être comparé à la valeur d'origine.
- Les journaux **déjà écrits** ne sont pas réécrits (pas de migration) : un secret déjà journalisé le reste. Aucune donnée utilisateur n'est supprimée.
- Les sorties conservées par les backends qui écrivent hors du dossier de données (journaux du client Codex ou Claude) ne sont pas couvertes.
- La commande vérifiée par le sandbox s'exécute avec un environnement vide (`--clearenv`) : les variables ne lui sont pas transmises.
