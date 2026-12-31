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

## Recette et essai à blanc (#143)

Les PR exécutent le typecheck et la suite déterministe, construisent **un seul VSIX** et distribuent cet artefact aux
recettes Ubuntu, Windows et macOS. Chaque recette installe le paquet dans un vrai VS Code avec profil, projet et
fournisseur factices. Elle contrôle activation, panneau, moteur embarqué, mission Managed, résultat, copie de
l'original avant remplacement et persistance après redémarrage. Linux exerce bubblewrap ; les deux autres systèmes doivent refuser clairement les opérations qui
l'exigent. Aucun fournisseur réel ni compte n'intervient.

Le job `publication-dry-run` dépend du paquet, des trois recettes et du moteur. Il refuse tout résultat autre que
`success` et exige trois rapports concordants : système, version, commit et SHA-256 du VSIX. Puis il appelle le
vérificateur existant jusqu'à la décision Marketplace, sans autorisation OIDC et sans envoi. Un contrôle absent,
ignoré, annulé ou en échec ne vaut jamais validation. Les rapports et le VSIX sont conservés comme artefacts du run.
Sur macOS, la racine jetable est créée sous `/tmp` afin de garder les chemins de sockets IPC de VS Code suffisamment
courts. Les requêtes utilisent le chemin du workspace fourni par VS Code ; les contrôles d'emplacement résolvent les
alias et la casse du lecteur sur Windows. Des délais bornés interrompent une recette bloquée, conservent les logs
et les observations de la webview, puis la font échouer.

Le SHA d'une PR est celui du commit de fusion synthétique testé par GitHub ; il ne valide pas à l'avance le futur
commit fusionné. Les contrôles sont donc rejoués sur la tête de `dev` après fusion.

La comparaison Marketplace est bloquante : même version et contenu vérifié identique donnent `published` sans envoi ;
contenu différent, téléchargement impossible ou identité invérifiable donnent un échec. La comparaison porte sur les
fichiers du paquet (le Marketplace peut changer l'enveloppe ZIP). Le SHA-256 relie en revanche les trois recettes au
VSIX candidat exact. Une panne de runner doit être diagnostiquée, jamais transformée en contrôle optionnel.

## Flux cible à approuver séparément — activation suspendue

Aucune fusion n'autorise actuellement la publication automatique. Avant l'activation, faire approuver ensemble :

1. Une **première version éligible explicite**, inscrite dans une configuration versionnée avec les branches admises.
   Choisir une version fonctionnelle nouvelle et non publiée, supérieure aux versions déjà livrées ; ne pas prendre
   automatiquement la version présente à l'installation du workflow. Refuser toute version inférieure au seuil.
2. Le déclenchement de `publish.yml` après fusion dans `dev` (version fonctionnelle `X.Y.n`, `n > 0`) ou `main`
   (jalon `X.Y.0` terminé et validé). Comparer la version au premier parent du commit fusionné ; version inchangée :
   terminer sans publication. Une hausse ne dispense jamais des règles de jalon.
3. Le contrôle intégral du **commit fusionné** et la publication du même artefact, sans reconstruction, après validation
   des trois empreintes. Trusted Publishing doit rester limité à `publish.yml`, environnement `marketplace`,
   `id-token: write` dans le seul job d'envoi, avec protection de l'environnement validée par le propriétaire.
4. L'intégration autorisée du workflow sur `main` et la configuration du Trusted Publisher. Sans cette autorisation,
   utiliser la recette de PR ; ne pas contourner la restriction de dispatch GitHub liée à la branche par défaut.

Texte proposé pour remplacer la règle de publication d'`AGENTS.md` **lors de cette activation seulement** :

> Publication Marketplace : uniquement par `.github/workflows/publish.yml` via Trusted Publishing. Après activation
> explicitement approuvée et à partir de la première version éligible configurée, fusionner une nouvelle version
> fonctionnelle dans `dev`, ou un jalon terminé dans `main`, autorise la publication automatique du VSIX exact validé
> sur Linux, Windows et macOS pour ce commit fusionné. Version inchangée : aucun envoi. Version déjà publiée : arrêt
> sans erreur seulement si l'identité est vérifiée ; conflit ou identité invérifiable : échec bloquant. Aucun tag ni
> release n'est créé par ce flux.

L'issue #143 reste ouverte jusqu'à validation de l'activation. Cette phase modifie la recette et les contrôles de
publication ; la recette a aussi révélé un défaut de livraison sous Windows, corrigé en 0.6.14.
