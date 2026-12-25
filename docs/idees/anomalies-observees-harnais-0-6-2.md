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

## Incident de recette : reprise non demandée de `visual-3` — cause **indéterminée**
**Constat** (recette dans le vrai VS Code, fixture `…-067-b`) : pendant R1, `visual-3` a été reprise et terminée (événements du moteur à 16:29:45 UTC, 3 requêtes locales, `sum.sh` réécrit) ; la personne dit n'avoir pas cliqué sur « Resume this mission » et a vu le bouton grisé et « The orchestrator is thinking » (état d'une reprise en cours), après une latence à l'ouverture de la conversation depuis l'historique.

**Ce que le code permet** : une exécution avec `mission: 'visual-3'` ne part que par `resumeMission` (bouton de la conversation), `decide` (tâche à approuver : aucune pour `visual-3`), `resume` (aucun émetteur dans la page) ou `send` (texte tapé, sans identifiant de mission). La carte d'historique « Resume » n'envoie que `historyResume` (sélection de la conversation, aucune exécution). Le moteur n'enregistre pas l'origine d'une reprise ; les journaux de l'extension non plus.

**Essais de reproduction** (harnais, groupes de diagnostic `ghostFast`, `ghostSlow`, `ghostClose`, `ghostSlow3`, `geometry` ; clics de pointeur réels à des coordonnées fixes, latence artificielle des réponses de l'hôte, la mission n'étant reprise que si un message `resumeMission` quitte la page) :
| Essai | Interaction | Résultat |
|---|---|---|
| G1 | sans latence, 3 clics à 80 ms sur « Resume » de la carte de B | 3 `historyResume`, **0** `resumeMission` ; B reste suspendue |
| G2 | latence 1,5 s, un clic toutes les 400 ms pendant ≈ 20 s (14 clics) | 0 `resumeMission` ; la conversation affichée bascule entre A et B, car la carte à ce point change quand la liste est redessinée ; B reste suspendue |
| G3 | latence 1,5 s, clic, fermeture de l'historique, clics au même point | 0 `resumeMission` (le point tombe sur la zone vide du message d'accueil tant que la conversation n'est pas affichée) |
| G4 | latence 3 s, 5 clics espacés de 1 à 1,5 s | 0 `resumeMission` |
| G5 | géométrie, 6 tailles de fenêtre (de 350×560 à 900×700) | le bouton de la conversation (y de 217 à 566) ne recouvre aucun bouton de l'historique |
Le panneau d'historique est opaque et superposé à la conversation tant qu'il est ouvert : un clic dessus ne peut pas atteindre le bouton de la conversation. Frappes clavier non essayées (aucun élément ne prend le focus à l'ouverture d'une conversation).

**Conclusion** : **non reproduit ; cause indéterminée.** L'hypothèse du double clic n'est pas établie. Ce n'est donc pas, à ce stade, un défaut établi de #107. Conséquence pratique : pour la suite de la recette, une instrumentation **temporaire**, jamais versionnée (clic ou touche : position, horodatage, nature de l'événement, bouton visé ; messages `resumeMission` avec identifiants ; aucun contenu de conversation) écrit `trace.log` dans le dossier de la fixture ; si l'incident se reproduit, elle montrera s'il s'agit d'un clic de souris, d'une touche ou d'un événement sans geste.

## Durée de la reprise (information)
Reprendre `visual-3` avec le faux fournisseur prend de 9 à 126 s selon les passes, pas « quelques secondes » : le moteur attend des cycles entre les étapes. À savoir pour la recette manuelle (ne pas conclure à un échec avant 3 minutes).
