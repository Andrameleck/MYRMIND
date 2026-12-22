# Ordre des blocs du contexte (mécanisme `context`, issue #28)

**Statut : à jour** · 20 décembre 2026 · sources : issue #28, `core/context-order.mjs`, `adapters/agent.mjs`, `scripts/ci/test-context-order.mjs`, [audit du contexte](../audit-contexte-phase-2.md).

## Ce que c'est

Le prompt d'un appel est fait de blocs (objectif, tâche, fichiers du projet, consignes, historique, messages, connaissances). Le mécanisme `context` d'ADAPTIVE peut en changer **l'ordre**, jamais le contenu : les blocs stables d'un appel à l'autre (objectif, fichiers) passent d'abord, les volatils (consigne d'action, refus, messages, connaissances, brief) ensuite. Le but : allonger le **préfixe commun** entre deux appels successifs sur la même tâche, condition pour que le fournisseur réutilise ce qu'il a déjà lu.

| État (`params.adaptive.context`) | Effet |
|---|---|
| `off` (défaut) | ordre historique, octet pour octet ; rien n'est mesuré |
| `observe` | l'ordre historique est envoyé ; le préfixe commun que l'ordre stable aurait donné est journalisé (`recommendation.recorded`, mécanisme `context`) |
| `on` | l'ordre stable est envoyé ; le préfixe commun obtenu est journalisé dans `usage.order` de l'appel |

Réglage : option `adaptive: { context: 'observe' }` de `runMission`, ou clé `adaptive` de la configuration du projet. Aucune interface n'a été modifiée.

## L'ordre stable

1. l'objectif ; 2. la liste des fichiers du projet puis leur contenu (ordre alphabétique) ; 3. la ligne de tâche ; 4. tout le reste, **dans l'ordre relatif qu'il avait**.

La ligne de tâche passe après les fichiers parce qu'elle nomme la révision, qui change à chaque réparation : devant, elle coupait le préfixe commun avant le code (constaté sur la mission témoin : 48 caractères de préfixe commun en ordre historique, 88 à 91 en ordre stable, avant même de compter des fichiers identiques).

## Ce qui est garanti

- Mêmes blocs, mêmes mots, même volume : seul l'ordre change (test : mêmes lignes, même nombre de fois, même longueur, dans les quatre organisations).
- Les consignes gardent leur formulation et leur ordre entre elles ; elles passent après les données.
- Déterministe, indépendant du fournisseur, de la modalité et de l'organisation (l'adaptateur commun s'en charge ; le moteur ne fait que dire le mode).
- `off` et `observe` envoient exactement le même texte.
- Aucun appel supplémentaire.

## Trois mesures, jamais confondues

| Mesure | Nature | Où |
|---|---|---|
| **Volume transmis** | exact ; **ne change pas** (même texte) | `report().contextOrder.volume` |
| **Préfixe commun** | exact (caractères) ; une *condition* du cache, pas un cache | `report().contextOrder.prefix`, `usage.order.prefix` |
| **Cache lu** | déclaré par le fournisseur (`usage.cacheRead`), par encodage | `report().contextOrder.cache` |

`report().contextOrder.economy` dit `claimed: false` : **aucune économie n'est affirmée par ce mécanisme.** Elle se lit sur les jetons pondérés d'une comparaison `off` contre `on` (mêmes missions, mêmes graines), avec la qualité et les reprises (issue #31). Si le fournisseur ne récompense pas l'ordre, le gain est nul, et c'est un résultat.

## Limites

- **Sélection avant ordre.** Les fichiers sont *choisis* selon la règle historique dans tous les modes (la place de 200 000 caractères est dépensée dans l'ordre historique du `writeSet`) ; en `on`, seuls les fichiers retenus (et les annonces « too large to be shown ») sont ensuite *écrits* par ordre alphabétique. Le sous-ensemble montré est donc identique à celui de `off` ; test de non-régression au-delà de la limite.
- **Une seule sélection, deux écritures.** La représentation historique et la représentation stable viennent de la même sélection de fichiers ; elles ne diffèrent que par l'ordre d'écriture. Ainsi, en `observe`, le préfixe stable prédit est exactement celui que `on` obtient (test sur deux appels successifs, fichiers d'ordre historique non alphabétique, tailles différentes, un fichier réécrit entre les appels), et la mesure « historique » de `on` est celle qu'auraient eu les appels historiques.
- **Tour de lecture.** Le texte « The files you asked for » ajouté après un `read` du modèle est identique dans les trois modes (même contenu, même volume) ; l'unique consigne sur `read` est dans le premier prompt, comme avant. Le mécanisme n'ajoute aucune consigne.
- Un tour de lecture ajoute le texte demandé en fin de prompt, après les blocs : il n'est pas réordonné.
- La mesure compare deux appels consécutifs **de la même tâche** (ou du même agent sans tâche) ; une session reprise chez le fournisseur n'est pas observable.
- Le préfixe commun est mesuré en caractères, pas en jetons.

## Mesure réelle de l'effet (étape 1A de #31)

**Résultat négatif dans les conditions testées** (Codex, `gpt-6.1-sol`, effort bas, appels indépendants, ≈ 47 000 caractères) : aucun cache attribuable au contenu, aucune différence entre ordre historique et ordre stable. Le préfixe commun plus long est une condition nécessaire, pas une preuve de cache. Aucune économie n'est déclarée ; le mécanisme reste désactivé par défaut. Détails, limites et empreintes des données : [sonde du cache, étape 1A](sonde-cache-1a.md).
