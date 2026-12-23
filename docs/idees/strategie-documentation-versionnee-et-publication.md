# Documentation versionnée, traçabilité des VSIX, régularisation de `main` et de la procédure Marketplace — proposition

Statut : **proposition pour validation**, 23 déc. 2026. Rien n'est appliqué : aucune synchronisation de `main`, aucun tag poussé, aucune publication, aucune modification des liens du README distribué. Elle prolonge l'investigation de publication ([investigations-documentaires-d0.md](investigations-documentaires-d0.md) § 4–5).

## 1. Besoins

Un utilisateur d'un VSIX donné doit pouvoir : (a) connaître le **commit source** et l'**empreinte** de ce VSIX ; (b) accéder à une **documentation compatible** avec cette version ; (c) distinguer la documentation **de développement** de la documentation **publique** ; (d) retrouver les anciennes références ; (e) voir les liens mis à jour **sans casser** les versions historiques.

État actuel : le VSIX n'embarque pas `docs/` ; les liens de son README visent `main` (0.4.0, 123 commits de retard sur `dev`) ; `build.json` porte version, commit, `dirty`, `skills` mais pas l'empreinte ; le tag `v0.6.0` n'existe qu'en local ; `publish.yml` n'est pas sur `main`.

## 2. Options de lien, évaluées

| Option | Immuable | Compatible avec la version | Dépend d'une autorisation | Maintenance | Cohérence avec les règles de publication | Risques |
|---|---|---|---|---|---|---|
| **A. Lien vers un commit** (`…/blob/<sha>/docs/…`) | oui | oui, exactement | non (le commit est sur `dev`) | le lien est écrit **à la construction** (le SHA est connu : `build.json`) | compatible : n'exige ni tag ni `main` | le SHA doit exister sur le dépôt distant au moment de la publication ; illisible pour l'humain ; une branche réécrite le casserait (l'historique n'est jamais réécrit : règle AGENTS.md) |
| **B. Lien vers un tag de version** (`…/blob/v0.6.0/…`) | oui si le tag n'est jamais déplacé | oui | **oui** : pousser un tag exige une autorisation explicite ; les tags `vX.Y.0` désignent des jalons, pas les versions intermédiaires (« pas de tag par version intermédiaire ») | simple à lire | **en tension** : les versions `X.Y.n` intermédiaires n'ont pas de tag par règle | inutilisable pour 0.5.x ; ne couvre que les jalons |
| **C. Documentation versionnée publiée** (site ou dossier par version) | oui par construction | oui | création d'un mécanisme de publication de documentation (nouveau) | **élevée** : un dossier par version, ou un outil, à maintenir | à définir ; hors du périmètre actuel | infrastructure disproportionnée pour l'état du projet |
| **D. Documentation minimale embarquée** dans le VSIX (`docs/user/`, limites, sécurité en bref) | oui | oui, par définition | non | modérée : taille du paquet, synchronisation à la construction | compatible ; modification de ce que contient le VSIX = livraison fonctionnelle | duplique la documentation si mal délimitée ; à limiter à la page des limites, au lexique et à la FAQ |

**Recommandation** (à valider) : **D + A**. Le VSIX embarque une documentation utilisateur minimale (limites, sécurité en bref, FAQ, lexique) qui décrit *exactement* cette version ; les liens vers le reste de la documentation visent le **commit de construction** (A). Le tag (B) s'ajoute **pour les jalons seulement**, quand sa publication est autorisée, comme alias lisible du même commit. Le choix de C est écarté pour l'instant ; il se reconsidérera si la documentation devient volumineuse et publique. Cette recommandation n'est pas retenue parce qu'elle est la plus simple, mais parce qu'elle ne dépend d'aucune autorisation, ne demande aucun mécanisme nouveau, et reste vraie pour chaque version (jalon ou non).

### 2 bis. Précisions sur la compatibilité documentaire

- Un lien vers un commit garantit **l'identité** du contenu référencé, non qu'il soit exact, complet ou compatible avec toutes les configurations. Prévoir des **contrôles de cohérence** entre la documentation embarquée et le comportement distribué (tests déterministes : niveaux d'autorisation et modalités, paramètres cités, versions, liens), exécutés à la construction.
- Avant toute publication, vérifier que **le commit référencé est accessible sur le dépôt distant** (requête en lecture seule sur le SHA) ; sinon la publication est refusée.
- Distinguer les **constructions propres** (`dirty:false`) des constructions avec modifications locales : une construction `dirty:true` n'est jamais présentée comme une reproduction exacte du commit indiqué ; elle peut être installée localement mais n'est ni enregistrée comme livraison ni publiée.

### 2 ter. Contenu de la documentation embarquée

Limité à ce qui sert l'utilisateur de cette version : démarrage, capacités, limitations, permissions, sécurité, FAQ essentielle, lexique minimal, renvois vers la documentation complète. Les pages sont **générées ou copiées à la construction depuis les sources de référence** de `docs/` ; aucune seconde documentation n'est maintenue à la main. Un test vérifie que chaque page embarquée est identique à sa source (ou à une extraction déclarée).

## 3. Traçabilité des VSIX et registre de livraison

Une **version logicielle** n'est pas un **artefact précis** : deux VSIX de même version peuvent différer (cas de 0.6.0 : métadonnée de construction seule).

1. `build.json` porte déjà `version`, `commit`, `dirty`, `skills`. Y ajouter, si utile, l'URL de documentation du commit et la date de construction. **L'empreinte du VSIX lui-même reste externe** (circularité) : elle va dans le registre.
2. **Registre de livraison** versionné, hors du VSIX, alimenté à la livraison (jamais reconstitué après coup). Champs : version ; commit source ; état `dirty` ; **SHA-256 du VSIX** ; **empreinte du contenu distribué** selon une méthode définie (par exemple SHA-256 du fichier de sommes triées des entrées de `extension/` hors `engine/build.json`, afin de comparer deux artefacts à contenu identique) ; date de construction ; résultats des tests (suite, typecheck, paquet, CI sur le commit) ; état d'installation ; état de publication ; procédure de publication employée ; éventuelle vérification de l'artefact **téléchargé depuis la galerie** (comparaison d'empreinte avec le registre).
3. **Un artefact enregistré n'est jamais modifié** pour lui faire correspondre une autre empreinte ; une nouvelle construction est une nouvelle ligne.
4. **Pas de donnée personnelle, d'identifiant ni de chemin privé** dans le registre (chemins relatifs ou symboliques, pas de répertoire personnel).
5. Contrôle avant publication : l'empreinte du VSIX à publier est celle du registre ; une différence de seule métadonnée est consignée, pas republiée.
6. La publication suit **une seule procédure documentée** (§ 4) ; la galerie est comparée au registre après coup.

L'implémentation du registre et de la documentation embarquée est **à préparer dans une proposition distincte** ; rien ici ne les met en œuvre.

## 4. Régularisation de la procédure Marketplace (état et propositions)

Faits (investigation, § 4.3) : `publish.yml` et `docs/publication.md` datent du 21 déc. 2026 ; `publish.yml` n'est pas sur `main` donc non lançable ; aucune exécution n'existe ; les versions 0.5.x–0.6.0 sont pourtant publiées (22 déc.) ; la procédure employée est **inconnue** ; le CHANGELOG de 0.6.0 dit que la publication publique « n'est pas autorisée par cette version (#61) » alors que la galerie la liste. **Ce sont deux constats distincts** : la mention historique du CHANGELOG (texte écrit avant la publication, conservé) et la présence de la version dans la galerie. Une note factuelle ultérieure peut expliquer l'écart sans réécrire l'historique ; la procédure qui a conduit à la publication reste **inconnue** et n'est pas supposée.

Propositions, chacune soumise à décision :
1. **Constat à consigner** par le mainteneur : comment 0.5.x–0.6.0 ont été publiées (le dépôt ne peut pas le dire). Si la voie était manuelle (`vsce publish`), décider si elle reste admise ou si `publish.yml` devient la seule voie.
2. **Rendre `publish.yml` lançable** : il doit être sur la branche par défaut. Cela exige de modifier `main`, ce que les règles réservent à une demande explicite ; un `dev → main` n'est **pas** une PR « limitée à un fichier » : il apporte **toutes** les différences entre les branches (aujourd'hui des centaines de commits depuis 0.4.0). Trois voies à comparer, aucune appliquée : (a) fusion complète de `dev` à la clôture de 0.7.0 (cohérente avec la règle « `main` aux jalons »), (b) une branche dédiée cherry-pickant seulement `publish.yml` vers `main` (modification limitée, mais écart d'historique à documenter et autorisation explicite), (c) lancer la publication depuis `dev` sans passer par GitHub Actions (hors de la règle actuelle). La PR décrira honnêtement son périmètre réel.
3. **Réconcilier la règle** d'AGENTS.md (« uniquement par `publish.yml` ») et la réalité : soit corriger la règle, soit régulariser la pratique.
4. **Contradiction du CHANGELOG** : décider si la mention « publication publique non autorisée » doit être corrigée dans une note (le texte de 0.6.0 reste historique).
5. **Synchronisation de `main`** : `main` porte le README et le code de 0.4.0 ; plan à décider : ne rien changer avant 0.7.0 **ou** régulariser plus tôt (voir le point 2) ; dans tous les cas sur autorisation explicite ; le push d'un tag de jalon sur autorisation séparée ; le tag `v0.6.0`, local, reste à décider.
6. **Liens du README du VSIX** : changer les liens vers `main` par des liens versionnés (option A) est une modification fonctionnelle livrée, décidée avec la prochaine livraison.

## 5. Ce que ce document n'autorise pas

Aucune synchronisation de `main`, aucun tag poussé, aucune publication, aucune release, aucune modification du README distribué, aucune connexion à un compte d'éditeur.
