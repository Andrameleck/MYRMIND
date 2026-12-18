# SOLO 0.4.0 : un agent autonome qui itère

**Un agent unique ne signifie pas une activation unique.** SOLO reste une seule unité de décision (aucun sous-agent, aucun message), mais peut être activé autant de fois que les preuves et le budget le justifient.

## La boucle
1. L'agent analyse l'objectif et **produit ou modifie** les livrables, et propose **une vérification** (une commande).
2. Le **moteur exécute** la vérification, confinée, sans modèle ; il enregistre ce qu'il a mesuré (`check.recorded` : réussite, code, origine diagnostiquée, certitude, empreinte de l'échec, comptes de tests, durée).
3. Le moteur **décide** sans modèle (`core/loop.mjs`, commande `loop.decide`, événement `loop.decided`) :
   - **accepter** : la vérification non triviale a réussi → validation *interne* (`internalValidation: passed`) ; la personne accepte ou non, la boucle ne l'accepte pas à sa place ;
   - **réparer** : la livraison est refusée avec la vérification pour preuve et une nouvelle activation reçoit la sortie réelle, le diagnostic et un **résumé compact** des tentatives (pas l'historique entier) ;
   - **arrêter** : avec un *kind*, une raison et une certitude.
4. Ce qui a été appris est **capitalisé** sans modèle : échec et résultat tenus par le moteur (rattachés à la révision et aux fichiers couverts), et une affirmation `fix-…` quand un échec a été réparé.
5. La mission se **clôt** sur l'attente de la personne (avec le motif) ou sur l'état final.
Aucun appel cognitif n'est exigé par étape : seules la production et la réparation en demandent.

## Conditions d'arrêt (kind)
| kind | Quand |
|---|---|
| `satisfied` | la vérification non triviale a réussi |
| `budget` | il reste moins que 1,5 × le coût moyen d'un appel, ou plus d'appel cognitif |
| `no-progress` | deux réparations de suite sans amélioration des comptes, ou deux régressions de suite, ou 4 réparations déjà faites |
| `repeated-error` | la même empreinte d'échec trois fois de suite (à la deuxième, l'agent est prié de **changer d'approche**) |
| `environment` | signature connue de l'environnement (réseau absent, nom non résolu, bac à sable) |
| `permission` | opération refusée faute de permission : la boucle n'élargit jamais les permissions |
| `human` | aucune vérification non triviale n'a pu être exécutée, ou l'agent a besoin de la personne |
| `unknown` | l'origine de l'échec n'est pas établie après deux réparations |
Le garde existant s'ajoute : les **mêmes fichiers** remis après un refus arrêtent la tâche (`task.stalled`). Les valeurs sont celles par défaut ; une mission peut les surcharger (`params.loop`).

## Origine d'une erreur : jamais un diagnostic incertain présenté comme établi
`core/diagnosis.mjs` ne dit **produit** que sur un signe positif (test qui échoue, assertion, erreur de syntaxe ou de référence dans le code du projet), **environnement** ou **permission** que sur une signature connue, **délai** pour un dépassement ; tout le reste, y compris une connexion refusée seule, une sortie vide ou des signes des deux côtés, est **inconnu** (`certainty: uncertain`), dit comme tel à l'agent (« origin NOT established »).

## Écrire des tests n'est pas valider
Les fichiers de test écrits par l'agent ne comptent pas. Seule compte la commande que le moteur a **exécutée** et qui a réussi, et une commande triviale (`true`, `echo`) ne prouve rien. Sans commande donnée par la personne, la livraison attend son acceptation ; une vérification **obligatoire impossible** laisse le travail non vérifié et n'est pas réparée.

## Continuité
Rien n'est conservé en mémoire du processus : la boucle se reconstruit du journal (`check.recorded`, `loop.decided`). Une mission dont le processus est tué entre deux tentatives reprend à l'endroit, sans décider deux fois la même révision (testé). Les modalités gérée, native et hybride sont inchangées : la boucle n'est qu'une décision de stratégie et une commande du cœur.

## Réutilisation par les autres organisations
Sont génériques et sans stratégie : `diagnose`, `signature`, `measure` (`core/diagnosis.mjs`), `decide`, `brief`, `next`, `checkHistory` (`core/loop.mjs`), les événements `check.recorded` et `loop.decided`, la commande `loop.decide`. Seul `strategies/index.mjs` (politique `agent`) les applique à SOLO. DÉLÉGATION, TEAM et HIVE pourront s'en servir sans adopter la même stratégie (par exemple pour détecter une boucle sans progrès ou une origine inconnue).

## Tests (`scripts/ci/test-solo-loop.mjs`, `test-diagnosis.mjs`)
Réussite dès la première activation ; plusieurs corrections ; régression introduite par une réparation, et régressions répétées ; erreur persistante identique ; mêmes fichiers remis ; absence de progression ; erreur environnementale ; diagnostic incertain ; budget épuisé ; vérification obligatoire impossible ; reprise après la mort du processus ; un projet autre qu'HydroSim (aucun scénario n'est connu de la boucle).
