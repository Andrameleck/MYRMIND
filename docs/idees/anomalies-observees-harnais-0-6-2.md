# Anomalies observées pendant la validation automatisée de la 0.6.2

Statut : **constats, non corrigés dans cette phase.** Aucun ne viole un critère d'acceptation de #67 ou de #82 tel que consigné dans `procedure-verification-visuelle-0-6-2.md` ; chacun est à confirmer à l'écran dans le vrai VS Code (voir `recette-residuelle-vscode-0-6-2.md`) avant toute décision. Observés avec `scripts/visual-harness/` (page et panneau réels, hôte simulé).

## 1. Le panneau d'historique reste ouvert après « Resume » sur une carte
- **Constat** : dans l'historique, le bouton « Resume » d'une carte ouvre la conversation dans la zone de discussion mais le panneau d'historique n'est pas refermé ; le test doit le refermer par le bouton d'historique.
- **Code concerné** : comportement existant du gestionnaire `historyResume` et de la page, sans lien avec la suspension (#67) ni avec les permissions (#82).
- **Impact** : confort ; pas de perte de données, pas de reprise de mission (le mot « Resume » désigne ici la reprise de la conversation).
- **À confirmer** dans VS Code : même comportement dans une barre latérale étroite ? Le libellé « Resume » de la carte prête à confusion avec « Resume this mission ».
- **Piste, hors périmètre** : fermer le panneau à l'ouverture ; renommer le bouton de la carte (« Open »).

## 2. La répétition des avertissements allonge le menu des permissions
- **Constat** : sous chacun des deux niveaux élargis, le texte « Platform … Known limit … » est répété ; le menu entier fait 2 827 caractères et 892 px de haut dans une fenêtre de 900 px (il dépasse donc ou touche le bas de la vue ; défilement à vérifier), et le texte de la limite connue y figure **deux fois** (une fois par niveau élargi).
- **Code concerné** : `vscode/permission-levels.json` (source unique) rendu par `vscode/media/main.js`.
- **Impact** : lisibilité de #82 ; l'information reste exacte et complète, les textes viennent de la source unique.
- **À confirmer** dans VS Code : hauteur réelle du menu dans la barre latérale, défilement, lisibilité en thèmes clair et sombre.
- **Piste, hors périmètre** : afficher l'exigence de plateforme et la limite une seule fois, en pied de menu.

## 3. Le bouton de reprise, déjà désactivé, reste visible quelques secondes
- **Constat** : après le clic, la page devient « occupée » (champ d'envoi : « Comment while it works », arrêt affiché) mais le bouton, **désactivé dès le premier clic**, n'est retiré de la conversation que 2 à 8 s plus tard, à la mise à jour suivante de la session (préparation de la reprise). Il n'est jamais **activé** pendant ce temps (échantillons toutes les 20 ms sur toutes les passes) : le double lancement reste impossible.
- **Écart avec la procédure** : le scénario 5 attend « le bouton est absent » pendant l'exécution ; il l'est dès que la reprise a commencé, pas pendant la préparation.
- **Impact** : cosmétique ; pas de risque fonctionnel observé.
- **À confirmer** dans VS Code. Si l'effet est gênant, retirer le bouton dès que l'état occupé arrive plutôt qu'à la mise à jour de session.

## 4. Le risque résiduel est affiché avec une précision excessive
- **Constat** (recette dans le vrai VS Code) : le message de suspension affiche « Residual risk: 0.2309415984877603 » alors que la probabilité correspondante est déjà donnée en pourcentage (« 23.09 % ») dans le motif.
- **Piste, hors périmètre, non engagée** : afficher en pourcentage avec deux décimales (« 23.09 % »). Le texte est produit par `vscode/suspension.js`.

## Incident de recette (à qualifier)
Pendant R1, la mission `visual-3` a été **reprise et terminée** (3 requêtes locales, dates du 17:29:45 au 17:30:00) alors que la personne dit n'avoir pas cliqué sur « Resume this mission » ; elle a vu le bouton grisé et « The orchestrator is thinking » pendant que la reprise s'exécutait, après une latence à l'ouverture de la conversation. Le code ne lance une reprise que sur le message `resumeMission` que le bouton envoie. Hypothèse à vérifier : un second clic sur la carte d'historique (latence perceptible) tombant sur le bouton de la conversation une fois la page redessinée. Non établi ; les journaux de l'extension n'enregistrent pas les reprises.

## Durée de la reprise (information)
Reprendre `visual-3` avec le faux fournisseur prend de 9 à 126 s selon les passes, pas « quelques secondes » : le moteur attend des cycles entre les étapes. À savoir pour la recette manuelle (ne pas conclure à un échec avant 3 minutes).
