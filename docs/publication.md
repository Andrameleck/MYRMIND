# Publier sur le Marketplace

**La publication est désactivée** (`.github/publication.json` : `"enabled": false`) : aucun envoi, ni automatique ni à la
main. Aucun jeton n'est stocké : GitHub prouve son identité au Marketplace (Trusted Publishing, OIDC).

## Ce qui déclenche quoi

| Événement | Contrôles | Publication, une fois activée |
|---|---|---|
| PR | oui (`test.yml`) | jamais |
| Fusion dans `dev` ou `main`, version inchangée ou abaissée | oui (`publish.yml`) | jamais |
| Fusion dans `dev` d'une nouvelle version `X.Y.n`, `n > 0` | oui, sur le commit fusionné | automatique, à partir de `firstVersion` |
| Fusion dans `main` d'un jalon `X.Y.0` | oui, sur le commit fusionné | automatique, à partir de `firstVersion` |
| Lancement à la main (`dev` ou `main`, version et commit nommés) | oui | seulement si demandée (`publish=true`) |

`.github/publication.json` porte les deux réglages : `enabled` et `firstVersion`, la **première version éligible**,
choisie explicitement (`null` : aucune publication automatique). Installer le workflow ne publie rien : la publication
est désactivée, aucune version n'est choisie, et une version déjà présente n'est pas une nouvelle version.

La comparaison se fait avec l'état de la branche avant le push (un push peut porter plusieurs commits) ; si cet état est
illisible, l'exécution échoue sans rien décider. La règle est dans `scripts/publication-plan.mjs`.

## À régler une fois (par le propriétaire)

1. Sur <https://marketplace.visualstudio.com/manage>, éditeur `Andrameleck` → *Trusted Publishing* → *Create* :
   propriétaire `Andrameleck`, dépôt `MYRMIND`, workflow `publish.yml`, environnement `marketplace`.
2. Sur GitHub, *Settings → Environments → New environment* `marketplace`, limité aux branches `dev` et `main`. Avec
   *Required reviewers*, chaque publication attend en plus une approbation ; sans eux, la fusion suffit.
3. `publish.yml` doit exister sur `main`, la branche par défaut, pour que GitHub propose son lancement à la main. Le
   déclenchement par push, lui, vaut sur toute branche qui porte le fichier.

## Activer

Après autorisation explicite, dans une PR : `enabled: true`, `firstVersion` (une version fonctionnelle nouvelle, non
publiée, supérieure à celles déjà livrées), et le test qui vérifie la désactivation
(`scripts/ci/test-publication.mjs`). La version qui porte l'activation n'est publiée que si elle est nouvelle et au
moins égale à `firstVersion`.

## Publier à la main

```bash
gh workflow run publish.yml --ref dev -f version=X.Y.Z -f commit=<SHA complet de dev>                  # essai à blanc
gh workflow run publish.yml --ref dev -f version=X.Y.Z -f commit=<SHA complet de dev> -f publish=true  # publication
```

## Avant tout envoi

Typecheck, suite complète et recettes sur trois systèmes, tous en `success` ; identifiant `andrameleck.curia`, version,
commit, changelog, skills épinglés (`scripts/skills.commit`), aucun fichier de clés ou de données dans le VSIX. Le VSIX
est construit une fois ; celui qui est envoyé est celui qui a été testé, vérifié par SHA-256.

- Une version déjà publiée n'est jamais renvoyée : contenu identique, rien à faire ; contenu différent, erreur.
- Une version plus ancienne que la plus récente publiée est refusée : publier un jalon `X.Y.0` depuis `main` **avant**
  toute version `X.Y.1` depuis `dev`.
- Un seul envoi à la fois ; le job d'envoi revérifie le Marketplace juste avant. Le Marketplace peut mettre quelques
  minutes à montrer une version : un second envoi est alors refusé par lui, et l'exécution échoue.
- GitHub ne garde qu'une exécution en attente d'envoi : une plus récente remplace la précédente. Une version ainsi
  sautée se publie à la main.

Une publication est **irréversible** : un numéro publié ne se réutilise pas, et la mise à jour part chez tous les
utilisateurs. La publication ne crée ni tag ni release.

## Recette et essai à blanc (#143)

Les PR exécutent le typecheck et la suite déterministe, construisent **un seul VSIX** et distribuent cet artefact aux
recettes Ubuntu, Windows et macOS. Chaque recette installe le paquet dans un vrai VS Code avec profil, projet et
fournisseur factices. Elle contrôle activation, panneau, moteur embarqué, mission Managed, résultat, copie de
l'original avant remplacement et persistance après redémarrage. Linux exerce bubblewrap ; les deux autres systèmes doivent refuser clairement les opérations qui
l'exigent. Aucun fournisseur réel ni compte n'intervient.

Le job `publication-dry-run` (dans `test.yml`, donc aussi sur les PR) dépend du paquet, des trois recettes et du moteur. Il refuse tout résultat autre que
`success` et exige trois rapports concordants : système, version, commit et SHA-256 du VSIX. Puis il appelle le
vérificateur existant jusqu'à la décision Marketplace, sans autorisation OIDC et sans envoi ; pour un commit qui ne\
change pas la version, le paquet est contrôlé mais rien n'est comparé. Un contrôle absent,
ignoré, annulé ou en échec ne vaut jamais validation. Les rapports et le VSIX sont conservés comme artefacts du run.
Sur macOS, la racine jetable est créée sous `/tmp` afin de garder les chemins de sockets IPC de VS Code suffisamment
courts. Les requêtes utilisent le chemin du workspace fourni par VS Code ; les contrôles d'emplacement résolvent les
alias et la casse du lecteur sur Windows. Des délais bornés interrompent une recette bloquée, conservent les logs
et les observations de la webview, puis la font échouer.

Le SHA d'une PR est celui du commit de fusion synthétique testé par GitHub ; il ne valide pas à l'avance le futur
commit fusionné. Les contrôles sont donc rejoués sur la tête de `dev` après fusion, par `publish.yml`.

La comparaison Marketplace est bloquante : même version et contenu vérifié identique donnent `published` sans envoi ;
contenu différent, téléchargement impossible ou identité invérifiable donnent un échec. La comparaison porte sur les
fichiers du paquet (le Marketplace peut changer l'enveloppe ZIP). Le SHA-256 relie en revanche les trois recettes au
VSIX candidat exact. Une panne de runner doit être diagnostiquée, jamais transformée en contrôle optionnel.

L'issue #143 reste ouverte jusqu'à la validation de l'activation.
