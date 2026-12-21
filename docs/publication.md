# Publier sur le Marketplace

La publication est **toujours déclenchée par une personne**. Aucun push, aucune fusion, aucun tag ne la lance, et aucun
jeton n'est stocké : GitHub prouve son identité au Marketplace (Trusted Publishing, OIDC).

## À régler une fois (par le propriétaire)

1. Sur <https://marketplace.visualstudio.com/manage>, éditeur `Andrameleck` → *Trusted Publishing* → *Create* :
   propriétaire `Andrameleck`, dépôt `MYRMIND`, workflow `publish.yml`, environnement `marketplace`.
2. Sur GitHub, *Settings → Environments → New environment* `marketplace`, avec *Required reviewers* : chaque publication
   attend alors une approbation. Sans ce réglage, l'environnement n'ajoute aucun contrôle.
3. `publish.yml` doit exister sur `main`, la branche par défaut, pour que GitHub propose son lancement.

## Publier

```bash
gh workflow run publish.yml --ref dev -f version=X.Y.Z -f commit=<SHA complet de dev>                  # essai à blanc
gh workflow run publish.yml --ref dev -f version=X.Y.Z -f commit=<SHA complet de dev> -f publish=true  # publication
```

Avant tout envoi : le commit demandé est la tête de la branche ; typecheck, suite complète et tests du paquet sur trois
systèmes ; identifiant `andrameleck.curia`, version, commit, changelog, skills épinglés (`scripts/skills.commit`),
aucun fichier de clés ou de données dans le VSIX. Une version déjà publiée n'est jamais renvoyée : le contenu identique
termine sans rien faire, un contenu différent est une erreur. Le VSIX envoyé est celui qui a été testé.

Une publication est **irréversible** : un numéro publié ne se réutilise pas, et la mise à jour part chez tous les
utilisateurs. La publication ne crée ni tag ni release.
