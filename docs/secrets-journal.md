# Secrets et journal (issue #10)

## Constat
Un test préliminaire (`scripts/ci/test-secrets.mjs`) a montré des **fuites réelles** : un secret écrit par un modèle, imprimé par une commande, présent dans une erreur de fournisseur ou donné par la personne se retrouvait dans les événements, la base SQLite, les fichiers `runs/*/act-N-answer.txt`, le rapport et les événements affichés. Seuls `writeConfig` et l'export du wiki étaient protégés.

## Principe : protéger les données sans changer ce que fait le moteur
La **détection** se fait par valeur (jamais par nom de champ : les événements portent des champs structurels `token` ou `key` qui ne sont pas des identifiants). Ce qu'on **fait** d'une valeur détectée dépend de la **classe du champ** qui la porte (`core/secrets.mjs`, `protect`) :

| Classe | Contenu | Si un secret y est détecté |
|---|---|---|
| descriptive | texte libre pour les personnes : `objective`, `title`, `text`, `summary`, `report`, `lesson`, `reason(s)`, `why`, `note`, `output`, `evidence`, `content`, `question`… | masqué (`[redacted]`), le texte continue |
| structurelle | identifiant, chemin, hachage, clé d'objet, valeur énumérée, **tout champ non listé** | **jamais modifiée** : la commande est **refusée** |
| exécutable | `command`, `check`, `test`, `argv`, `args`, `script` | **jamais modifiée ni exécutée depuis une copie masquée** : la commande est **refusée** |

Un champ inconnu est structurel : il échoue du côté sûr (un refus visible), pas du côté de la fuite ni d'une altération silencieuse.

## Ce que fait le moteur (`core/engine.mjs`)
- Métadonnées de la commande (`key`, `type`, `mission`, `author`, `causedBy`, `correlation`) : un secret y est **refusé**. Le refus est journalisé sous une clé neutre `withheld:<seq>` et dit **où** était le secret, jamais **ce qu'il était** (`refused: a secret in executable field command; it is not stored and nothing was run from it`).
- Charge utile : les champs descriptifs sont masqués, les autres passent tels quels aux gestionnaires, au hachage et aux événements. Les résultats mesurés (`pass`, `code`, `trivial`…) ne sont jamais touchés : la protection ne peut transformer ni un contrôle échoué en réussi, ni l'inverse.
- Un refus ne laisse aucun résultat enregistré : un contrôle dont la commande contient un secret n'est pas consigné comme réussi ni échoué.
- Idempotence : le hachage d'une commande porte sur la charge utile protégée. Deux commandes qui ne diffèrent **que par la valeur** du secret dans un champ descriptif sont donc les mêmes (leur événement stocké est identique) ; toute autre différence les distingue (testé). Un refus pour secret n'est jamais confondu avec la commande d'origine.
- Rejeu : le journal stocké est la vérité ; `replay` reconstruit le même état (testé dans les quatre organisations).

## Autres chemins (`app/mission.mjs`)
- Fichiers `runs/…`, événements montrés pendant l'exécution (`onEvent`), raison d'arrêt : masqués.
- Erreurs levées par `runMission` : message (et pile) expurgés, le type et le code sont conservés.
- `sessions.json` : une session est un identifiant pour reprendre, elle n'est **jamais réécrite**. Une entrée qui contient un secret est **omise** (cette session ne reprendra pas), avec un avertissement (`keepSessions`). Fichier en 0600.
- Un secret dans une commande de test donnée par la personne (`params.test`) refuse la création de la mission, explicitement et sans stocker la valeur.

## Sauvegardes (`adapters/agent.mjs`, `apply()`)
Les fichiers remplacés par un agent sont sauvegardés **tels quels** pour pouvoir annuler une livraison. Politique :
- la sauvegarde reste **fidèle** : une copie expurgée ne restaurerait pas le fichier, et on ne prétend pas pouvoir restaurer fidèlement un fichier expurgé ;
- elle est écrite en 0600 (dossiers 0700) ; `backup`, `runs` et `sessions.json` sont des chemins **privés** du dossier de données, jamais publiés par le dépôt partagé ;
- le secret du **projet** s'y trouve parce que le projet le contenait déjà ; il n'apparaît ni dans le journal, ni dans la base, ni dans les runs, ni dans le rapport (testé) ;
- aucune sauvegarde existante n'est modifiée ni supprimée.
Limite : tant que cette politique n'est pas renforcée (chiffrement ou référence), aucune fonction ne doit partager un dossier de données avec ses sauvegardes. **Issue de suivi bloquante : #18.**

## Tests (`scripts/ci/test-secrets.mjs`)
Fausses clés plantées dans l'environnement, un fichier du projet, ce que dit un modèle, ce qu'imprime une commande, une erreur, ce que donne la personne ; balayage de tous les événements (toutes colonnes), du rapport, des événements affichés et de tout le dossier de données. S'y ajoutent : classement des champs, refus des métadonnées / clés d'objet / valeurs structurelles, idempotence, **équivalence de comportement** (une mission avec secrets dans son texte descriptif décide, mesure, accepte et rejoue exactement comme sans, dans les quatre modes), résultats de contrôle conservés (commande telle qu'écrite, résultat mesuré), sessions, erreurs levées, sauvegardes fidèles et privées. Le balayage est vérifié non aveugle.

## Limites
- Un secret **sans forme reconnaissable**, absent de l'environnement et non enregistré ne peut pas être détecté.
- Un champ descriptif non listé est traité comme structurel : un secret y provoque un refus plutôt qu'un masquage (à compléter si une nouvelle donnée textuelle apparaît).
- Les journaux **déjà écrits** ne sont pas réécrits : un secret déjà journalisé le reste. Aucune donnée n'est supprimée.
- Les journaux propres aux clients Codex ou Claude, hors du dossier de données, ne sont pas couverts.
- Le sandbox s'exécute avec un environnement vide (`--clearenv`) : les variables ne lui sont pas transmises.
- Une valeur masquée est irréversible : on ne peut plus la comparer à l'original.

## Révision du commit `0b5208a` : quatre corrections

1. **Refus avant exécution.** Le contrôle est au point qui précède réellement l'exécution (`tests()` de `adapters/agent.mjs`), donc pour toutes les voies : commande proposée par l'auteur, commande de la personne, vérification déterministe, reprise d'une mission. Une commande qui contient un secret n'est ni exécutée ni remplacée par une copie masquée. Le refus n'est pas un échec du produit : aucun résultat (réussi ou échoué), aucun verdict, donc aucune preuve positive ou négative ; la vérification est « non disponible » avec la raison. Si une seule commande d'une vérification est refusée, aucune n'est exécutée et la vérification n'établit rien. Un test observe directement l'exécuteur (`exec` injectable) : zéro appel.
2. **Idempotence entre versions.** Le hachage d'une commande sans secret est celui d'avant (quatre éléments, charge utile telle qu'envoyée). Seul un refus ajoute un marqueur. Une commande déjà stockée avec la charge brute reste reconnue comme doublon. Aucun ancien journal n'est réécrit. Le test ouvre un journal produit par le moteur de `c77fc04` (`scripts/ci/fixtures/`) et réémet ses commandes.
3. **Sessions.** Une session qui contient un secret est écartée de la mémoire de l'exécution : à la lecture du fichier, à la réception d'un identifiant et avant toute reprise (la reprise est alors désactivée). `sessions.json` est mis en 0600 même s'il existait déjà (`chmod` à la lecture et à l'écriture). Testé avec un fournisseur de substitution qui garde des sessions.
4. **Livraison sans fichier.** L'empreinte d'un rapport seul est construite à partir du texte admissible (`scrub`) : identique à l'ancienne tant qu'il n'y a pas de secret, jamais un refus artificiel sinon. L'empreinte d'une livraison avec fichiers n'est pas touchée.

**Classe descriptive.** Elle s'applique aux chaînes (et listes de chaînes) sous la clé descriptive, pas aux données structurelles d'un objet qu'elle contient : leurs champs retombent en structurel, donc refusés plutôt qu'altérés.
Limite : deux livraisons de rapport qui ne diffèrent que par la valeur du secret ont la même empreinte.

## Identifiants des clients (#131, version 0.6.9)
L'identifiant du client Claude est **prêté** pour la durée d'un appel (`adapters/login-loan.mjs`) : copie dans le dossier de configuration du client, retirée à la fin de l'appel même en cas d'échec ; seules les sessions sont conservées dans `clients/`. Un jeton renouvelé est reporté dans le dossier de connexion de MYRMIND (jamais dans la connexion de tous les jours). Les copies laissées par les versions antérieures ne sont ni lues, ni modifiées, ni supprimées : `logins.legacy` les liste, `logins.setAside` en déplace une sur demande. Limites : seul `.credentials.json` est retiré ; le prêt n'isole pas l'identifiant des commandes du modèle pendant l'appel (voir `docs/idees/securite-identifiants-18-61-note-conception-commune.md`).
