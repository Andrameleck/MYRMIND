# Automatisation de la vérification visuelle (étude de faisabilité et essai)

Statut : **essai minimal, non intégré à la CI, sans valeur de validation par lui-même.** Il vérifie des comportements de l'interface sur des données factices ; il ne remplace pas la lecture à l'écran dans le vrai VS Code (rendu, thèmes réels, largeur du panneau).

## Options examinées
| Option | Faisabilité ici | Raison |
|---|---|---|
| `@vscode/test-electron` | non retenue | exige un VS Code téléchargé et un affichage (aucun `Xvfb` installé) ; les tests d'extension n'accèdent pas au contenu d'une webview (iframe), donc ni bouton ni texte de la page |
| Playwright `_electron` sur VS Code | non retenue | même besoin d'affichage ; le bac à sable d'Electron est soumis à la même restriction système que Chromium ci-dessous |
| Chromium du cache Playwright | **impossible sans contournement** | refuse de démarrer : le système restreint les espaces de noms utilisateur (AppArmor) ; la seule issue proposée est `--no-sandbox`, non retenue (protection non contournée) |
| **Firefox (snap) headless + WebDriver BiDi** | **retenue** | démarre sans rien désactiver (confinement du snap), profil jetable, aucune dépendance npm (client BiDi minimal en `WebSocket` de Node 22) |

## Ce que fait l'essai (`scripts/visual-harness/`)
`node scripts/visual-harness/trial.mjs [dossier de captures]` : dossier temporaire où `HOME`, `MYRMIND_HOME` et `MYRMIND_CONFIG_HOME` du processus et du moteur sont jetables, faux fournisseur en boucle locale (port libre), fixture de #107 réutilisée telle quelle, puis :
- **réel** : `vscode/panel.js` et ses gestionnaires, la page (HTML, CSS, JS et sa politique de sécurité de contenu), le processus moteur `app/cli.mjs` ;
- **doublure** : le module `vscode` (notifications enregistrées, réponse d'une boîte modale choisie par le test), le navigateur, les variables de thème (approximation de Dark Modern / Light Modern appliquée par l'API CSSOM, car la politique de la page interdit un `<style>` injecté).

## Résultat (un essai complet : 7 vérifications, toutes réussies ; 82 s)
| Vérification | Résultat |
|---|---|
| Isolation : `HOME`, données, configuration du processus et du moteur jetables ; dates des données réelles inchangées (lecture des dates seulement) | passe |
| Settings : seul le fournisseur `local` et le modèle `fk` | passe |
| Scénario 7 : conversation A, les deux missions décrites suspendues, un seul bouton | passe |
| Scénarios 1 à 3 : message de suspension, texte de promesse, bouton | passe |
| Scénarios 4 à 6 : double clic = une seule reprise, bouton retiré, mission terminée (3 requêtes locales), conversation non dupliquée | passe |
| Scénario 11 : captures claire et sombre | produites (approximation) |
| #82 : les trois niveaux et leurs textes issus de la source unique, consentement refusé = niveau inchangé, accepté = enregistré dans la configuration jetable et conservé après rechargement | passe |

## Ce qui a été trouvé en chemin
- Mon premier essai a échoué par **course du harnais** (attente satisfaite par la conversation précédente encore à l'écran) : la vérification attend désormais le titre de la conversation. Sans cela, un test rapide peut cliquer le bouton d'une autre conversation.
- La reprise de `visual-3` par la vraie page puis le vrai moteur prend de **0 à ~50 s** selon les essais (temps réel entre étapes du moteur), pas « quelques secondes » : la procédure manuelle doit attendre plus longtemps avant de conclure à un échec.
- Dans la vraie page, le bouton « Resume » d'une carte de l'historique ouvre la conversation **sans refermer** le panneau d'historique (comportement du code existant, non lié à #67). À confirmer dans VS Code.
- Le menu des niveaux de permission est **très long** (le texte « Platform… Known limit… » est répété sous chaque niveau élargi) : lisibilité à juger à l'écran (#82).

## Limites
Ne couvre pas : le vrai VS Code (hôte, iframe de webview, notifications, thèmes réels, largeur réelle de la barre latérale, F5), ni le rendu final. Scénarios non exécutés dans l'essai mais réalisables avec les mêmes outils : 8 (texte tapé), 9 (changement de conversation après le clic), 10 (réouverture sur les mêmes données), 12 (guillemets inverses dans un message du journal ; demande d'ajouter un message à la fixture). Scénario 11 : seule la lisibilité fonctionnelle est vérifiable ; le jugement esthétique reste humain, sur capture.
