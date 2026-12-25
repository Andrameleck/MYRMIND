# Recette résiduelle dans le vrai VS Code (0.6.2) — minimale

Statut : **à exécuter par la personne, après lecture des résultats automatisés** (`harnais-validation-fonctionnelle.md`) et des captures. Elle ne couvre que ce que le harnais ne peut pas juger : rendu réel, thèmes réels, largeur réelle du panneau, boîte de dialogue native, redémarrage réel de VS Code. Durée estimée : 10 à 15 minutes. Données factices uniquement ; aucune installation.

## Préparation (si une mission est lancée depuis l'hôte F5, le contrôle d'isolation est obligatoire)
1. Régénérer la fixture, démarrer l'hôte F5 et faire le contrôle d'isolation comme dans `procedure-verification-visuelle-0-6-2.md` (§ Préparation, points 1 à 4). **Ne rien cliquer d'autre qu'avant son résultat « ISOLATED ».**
2. Réglages : seuls `local` et `fk` doivent apparaître.

## À regarder (cocher)
| # | Quoi | Attendu | Pourquoi ici |
|---|---|---|---|
| R1 | Conversation B (« make sum.sh add (alone) ») en thème **sombre** puis **clair** réels, barre latérale **étroite** puis large | message de suspension et bouton lisibles, pas de texte coupé ; aspect acceptable (contraste, espacements) | le harnais n'a que des variables de thème approchées |
| R2 | Conversation A (deux missions suspendues) | un seul bouton, sous le dernier message | rendu seulement |
| R3 | Un **seul** clic sur « Resume this mission » (isolation faite) ; attendre jusqu'à 3 minutes | le bouton se grise puis disparaît ; le champ d'envoi indique le travail ; **Completed** s'affiche ; pas de notification d'erreur | échanges réels iframe ↔ hôte ; durée réelle |
| R4 | Après R3, fermer VS Code complètement et le rouvrir sur la fixture (mêmes dossiers jetables) puis ouvrir A | A toujours suspendue, même motif, un bouton | le harnais ne fait qu'un nouvel hôte simulé |
| R5 | Menu des permissions (#82) : ouvrir, lire | trois niveaux, textes compréhensibles ; longueur du menu acceptable (anomalie 2) | lisibilité réelle |
| R6 | Choisir « Hybrid » : lire la boîte de dialogue, **Annuler** ; recommencer et **Autoriser** puis revenir à « Managed » | boîte native lisible, avec l'exigence de plateforme et la limite ; annuler ne change rien ; abaisser ne demande rien ; la fixture est jetable, aucun risque | boîte native, non simulable |
| R7 | Historique : « Resume » sur une carte | noter si le panneau d'historique reste ouvert (anomalie 1) | confirmation d'une anomalie |
| R8 | (facultatif) Cohérence de la page des réglages de MYRMIND avec les réglages de VS Code | pas d'incohérence de vocabulaire des niveaux | #82 |

## Fin
`node scripts/visual-fixture-prepare.mjs --stop <dossier>` ; fermer l'hôte F5. Un défaut constaté ici bloque la fusion de #107 ; une anomalie des fiches `anomalies-observees-harnais-0-6-2.md` ne la bloque pas sauf décision contraire.
