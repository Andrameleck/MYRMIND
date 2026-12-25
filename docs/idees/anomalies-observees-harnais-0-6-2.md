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

## Reprises observées pendant la recette dans le vrai VS Code
Trois reprises de mission ont eu lieu pendant la recette (fixtures `-b`, `-c`, `-d`), alors que la procédure demandait de ne pas cliquer sur « Resume this mission ». Les traces temporaires (clic ou touche : position, horodatage, `isTrusted`, `detail`, bouton visé ; messages `resumeMission` avec identifiants ; aucun contenu de conversation) établissent pour les deux dernières, et pour la première par les événements du moteur, que :
- chaque reprise est précédée d'un **clic de souris réel** (`trusted: true`, `detail: 1`) sur le bouton « Resume this mission », puis d'un `resumeMission` reçu par l'hôte moins d'une seconde plus tard ;
- aucune reprise n'a eu lieu sans clic enregistré, ni après un redémarrage de l'hôte (`0 resumeMission` après la relance qui a servi à R4).
Ces traces établissent des clics, **pas leur intention** : elles ne prouvent ni un déclenchement automatique, ni une erreur de la personne. La cause du premier incident (fixture `-b`, avant l'instrumentation) reste **indéterminée**.

**Essais de reproduction** (harnais, groupes de diagnostic `ghostFast`, `ghostSlow`, `ghostClose`, `ghostSlow3`, `geometry` ; clics de pointeur réels à coordonnées fixes, latence artificielle des réponses de l'hôte) : 0 `resumeMission` sur tous les essais ; les deux boutons ne se recouvrent dans aucune des 6 tailles de fenêtre essayées ; le panneau d'historique, opaque, empêche un clic d'atteindre le bouton de la conversation tant qu'il est ouvert.

**Constats ergonomiques tirés des traces** (réels, non corrigés) :
5. **Latence d'ouverture d'une conversation** : de la carte d'historique à l'affichage du titre, 6,7 s à 7,2 s sur quatre ouvertures.
6. **Pas de retour visuel immédiat à la reprise** : entre le clic sur « Resume this mission » et la première requête du moteur il s'est écoulé 25,4 s (B, fixture `-c`) ; pendant ce temps la page garde le message « Suspended », le bouton grisé et « The orchestrator is thinking », sans signe distinct de progression. La suspension, la préparation de la reprise et l'exécution se distinguent mal.
7. **Glissement de mise en page sous le pointeur** : après le premier clic sur « Resume » de la carte, la carte de la conversation devient la conversation courante et son premier bouton « Resume » est remplacé par « Open » ; un second clic au même endroit (4 fois sur 4 dans la recette) ferme l'historique. Même mécanisme à l'origine d'un clic à côté de l'intention.
8. **Risque ergonomique de déclenchement involontaire** : la reprise est lancée par un seul clic, sans autre signe, sur un bouton situé près du bas de la vue, là où l'on clique naturellement pour donner le focus ; combiné à 5 à 7, le coût d'un clic non voulu est une mission relancée.
Ne pas ajouter systématiquement une boîte de confirmation : privilégier la gestion des transitions (retour visuel immédiat, stabilité de la mise en page).

## Durée de la reprise (information)
Reprendre `visual-3` avec le faux fournisseur prend de 9 à 126 s selon les passes, pas « quelques secondes » : le moteur attend des cycles entre les étapes. À savoir pour la recette manuelle (ne pas conclure à un échec avant 3 minutes).
