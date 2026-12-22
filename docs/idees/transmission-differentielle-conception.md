# Transmission différentielle des fichiers : conception proposée (issue #30)

**Statut :** conception, **rien n'est implémenté** · **Date :** 2026-12-20 · **Sources :** issue #30, [audit du contexte](../audit-contexte-phase-2.md) (candidate 3), `core/sessions.mjs`, `adapters/agent.mjs`, `core/perimeter.mjs`, journaux du banc (lecture seule).

## 1. Ce que les faits permettent

- **Aucun appel du banc n'a eu de continuité.** Les 81 `session.used` des journaux du palier 1 sont tous `policy: stateless`, `resume: false`. Il n'existe donc, dans les mesures, aucun appel auquel la transmission différentielle aurait pu s'appliquer ; les « 70 à 90 % de fichiers identiques » de l'audit sont un **potentiel en nombre de fichiers**, pas une économie, et restent **sans mesure en octets**.
- **La continuité est un état du fournisseur**, pas de MYRMIND : `choose()` (`core/sessions.mjs`) ne reprend une session que si la politique n'est pas `stateless`, que l'accès sait reprendre, que la session précédente est ouverte, sur la même ressource, et (en `hybrid`) sous 60 % de la fenêtre et 8 tours. Le client peut aussi la perdre (`LOST`, reprise unique avec le prompt complet). Le défaut de l'application est `hybrid`, celui du banc `stateless`.
- **Un fichier n'est « déjà dans le contexte du modèle » que dans la session qui l'a reçu.** Le vérificateur est un autre agent que l'auteur : sa session ne contient pas ce que l'auteur a reçu ou écrit. L'indépendance de la vérification (CORE) interdit de la faire juger sur une référence à quelque chose qu'elle n'a pas lu.
- **Le moteur sait prouver qu'un fichier est inchangé** : `snapshot()` donne un SHA-256 des octets. « Inchangé » est donc un fait calculé par le moteur, jamais une affirmation du modèle ; une régression dans un fichier est, par construction, un changement d'octets, donc le fichier est renvoyé en entier.
- Le faux client sait reprendre une session (`fakeBackend({ resume: true })`) : la simulation déterministe est possible sans appel réel.

## 2. Principe

Un fichier n'est remplacé par une référence que si **les trois conditions** tiennent : (1) la **continuité est garantie** pour cet appel ; (2) **cette session a déjà reçu exactement ces octets** (empreinte égale à celle du registre) ; (3) l'action est dans le périmètre autorisé. Sinon, texte complet. Aucune suppression, jamais : ce qui n'est pas renvoyé est dans le contexte de la session, et `read` reste disponible.

## 3. Conception

### Mécanisme
`differential` dans ADAPTIVE (`params.adaptive.differential` : `off` par défaut, `observe`, `on`), **indépendant** de `context` (ordre) et `selection` (code du `reply`). Commun aux quatre organisations (dans l'adaptateur, comme les deux précédents) ; ne nomme ni organisation ni fournisseur.

### Registre de ce qui a été donné
Dans l'adaptateur, en mémoire : `Map<identifiant de session du fournisseur, Map<chemin, empreinte>>`, alimenté à **chaque envoi réussi** avec ce que le prompt a réellement contenu (fichiers montrés, tour de lecture compris). Il n'est jamais persisté : après un redémarrage il est vide, donc tout est renvoyé en entier (sûr par défaut). Il n'enregistre pas ce que le modèle a écrit lui-même (prudence : on ne suppose rien).

### Continuité garantie (toutes les conditions)
1. politique de session ≠ `stateless` et décision `resume: true` du cœur pour cet appel ;
2. le client a effectivement repris (`held` défini, pas de `LOST` pendant l'appel : en cas de reprise après perte, le prompt est **reconstruit en entier**, ce qui impose que `ask()` reconstruise le texte au lieu de réutiliser le même) ;
3. même ressource et même modèle que l'appel qui a enregistré l'empreinte ;
4. le registre de cette session contient le chemin avec la même empreinte ;
5. ni `hybrid` « context full », ni « too many turns » ne s'applique (déjà exprimé par `resume`).

### Périmètre en deux étapes (la seconde dépend des mesures de #31)
- **Étape A : `observe` partout** (`repair`, `verify`, `reply`, et les autres appels avec code) : journalise, par appel, les octets qui seraient évités, les raisons de non-application (`stateless`, `no-ledger`, `lost`, `other-resource`, `changed`…), et l'applicabilité réelle (part des appels où la continuité tenait).
- **Étape B : `on` pour `repair` seulement** : l'auteur reprend sa propre session et a reçu les fichiers qu'il a livrés ; c'est le cas où l'information est dans son contexte sans ambiguïté.
- **Étape C (non proposée maintenant)** : `verify`. Elle ne sera envisagée qu'avec les mesures de qualité de #31 (taux de faux « pass », régressions manquées), **jamais pour la vérification finale d'une tâche `critical` ni pour `final-check`**, et seulement quand la session du vérificateur a elle-même reçu les octets.

### Ce qui remplace un fichier inchangé
Une ligne par fichier, dans le bloc des fichiers : `--- chemin (unchanged since the version you were given, sha256 <12 premiers caractères>)`. Les fichiers modifiés ou nouveaux sont écrits en entier. La liste des fichiers du projet, la tâche, les critères, les refus et le reste du prompt sont inchangés ; l'ordre stable (#28) s'applique aux deux représentations comme avant.

### Mesures (`report().contextDifferential`, séparé des autres)
Octets et fichiers envoyés / référencés, raisons de non-application, part des appels à continuité garantie, **cache lu et jetons déclarés par le fournisseur** (la référence réduit le texte envoyé, pas forcément ce que le fournisseur facture pour une session reprise : à mesurer, jamais supposé), `economy.claimed: false`.

## 4. Invariants et tests prévus

| Invariant | Test |
|---|---|
| `off` identique ; `observe` envoie le texte exact de `off` | texte égal, quatre organisations |
| Aucune référence sans continuité | `stateless`, session perdue (`LOST`), autre ressource, autre modèle, `hybrid` plein, registre absent → texte complet |
| Une régression n'est jamais cachée | fichier « inchangé » modifié d'un octet entre deux révisions → renvoyé en entier |
| L'indépendance du vérificateur | la session du vérificateur ne bénéficie jamais du registre de l'auteur ; `verify` n'est pas en périmètre `on` à l'étape B |
| Reprise après perte | le second essai contient tous les fichiers |
| Pas d'écriture du registre en cas d'échec d'envoi | un appel en erreur n'enregistre rien |
| Indépendance des trois mécanismes | huit combinaisons `context` × `selection` × `differential` : mêmes lignes hors fichiers, volume décrit |
| Journal et rejeu | vieux journaux sans `usage.differential` tolérés ; rejeu identique |
| Simulation | faux client avec `resume: true` : missions à plusieurs révisions, octets évités exacts |

## 5. Risques et limites

- **Applicabilité peut être nulle** : tant que les missions tournent en `stateless` (banc) ou sur un accès qui ne reprend pas, le mécanisme ne s'applique jamais. L'étape A le dira avant d'investir davantage.
- **Le fournisseur peut tronquer ou résumer** une session longue sans que MYRMIND le sache ; seuls les garde-fous `hybrid` (fenêtre, tours) le bornent. Une réponse qui trahirait un contexte perdu se verrait dans la qualité (#31), pas dans le moteur.
- **Un prompt repris peut ne pas être moins coûteux** : si le fournisseur refacture l'historique, la référence n'économise que le texte ajouté. À mesurer avec un vrai fournisseur (appel réel, à autoriser séparément).
- **Biais de la mesure en observe** : sans reprise de session, `observe` ne voit que le potentiel ; il ne prouve pas qu'un modèle reprendrait avec ce contexte.

## 6. Ce que je ne ferai pas sans accord

Aucune étape B tant que l'étape A n'a pas montré une applicabilité et un gain non nuls en simulation et en mesure ; aucun périmètre `verify` ; aucune persistance du registre ; aucun appel réel.

## 7. Questions ouvertes pour la décision

1. Étape A seule dans la première PR (recommandé), ou A + B ?
2. Le registre en mémoire suffit-il, ou la reprise d'une mission interrompue doit-elle rester en texte complet (position actuelle : oui, texte complet) ?
3. Faut-il imposer `sessions: hybrid` au banc de #31 pour que le mécanisme puisse s'appliquer (aujourd'hui `stateless` partout) ?
