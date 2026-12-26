# Harnais local de validation fonctionnelle de l'interface

Statut : **outil de développement, exécution locale, hors CI.** Il vérifie des comportements de la page et du panneau de MYRMIND sur des données factices, de façon répétable. Il **ne remplace pas** la lecture à l'écran dans le vrai VS Code (rendu, thèmes réels, largeur du panneau, boîtes de dialogue natives) : voir la recette résiduelle (`recette-residuelle-vscode-0-6-2.md`). Anomalies observées : `anomalies-observees-harnais-0-6-2.md`.

## Options examinées
| Option | Faisabilité ici | Raison |
|---|---|---|
| `@vscode/test-electron` | non retenue | exige un VS Code téléchargé et un affichage (aucun `Xvfb`) ; les tests d'extension n'accèdent pas au contenu d'une webview (iframe) |
| Playwright `_electron` sur VS Code | non retenue | même besoin d'affichage ; même restriction système que ci-dessous |
| Chromium du cache Playwright | **impossible sans contournement** | refuse de démarrer : le système restreint les espaces de noms utilisateur (AppArmor) ; la seule issue proposée est `--no-sandbox`, non retenue (protection non contournée) |
| **Firefox (snap) headless + WebDriver BiDi** | **retenue** | démarre sans rien désactiver (confinement du snap), profil jetable, aucune dépendance npm (client BiDi minimal sur le `WebSocket` de Node 22) |

## Prérequis
- Linux, Node ≥ 22 (`WebSocket` global), `git` et `tar` (contrôles négatifs seulement) ;
- Firefox installé en snap (`/usr/bin/firefox`) ; il faut pouvoir écrire dans `~/snap/firefox/common/` (profil jetable) ;
- aucun accès réseau, aucun identifiant, aucune dépendance npm.

## Exécution
```
node scripts/visual-harness/run.mjs [--only read,resume,race,typed] [--serial] [--out <dossier de captures>] [--repo <arbre>] [--controls]
```
- Sans option : les quatre groupes de scénarios s'exécutent **en parallèle**, chacun dans son processus et son monde (≈ 55–65 s au total, jusqu'à ≈ 150 s quand la reprise est lente). `--serial` : l'un après l'autre.
- Code de sortie 0 = tous les scénarios passent et les dates des données réelles sont inchangées. Les captures vont dans `<dépôt>/../myrmind-harness-out/` par défaut ; un échec ajoute `failure-<groupe>-<n>.png` et le texte de la page.
- Groupes de **diagnostic** (hors exécution par défaut, à demander avec `--only`) : `ghostFast`, `ghostSlow`, `ghostClose`, `ghostSlow3` (clics de pointeur réels à coordonnées fixes avec latence artificielle des réponses de l'hôte : une reprise peut-elle partir sans clic sur le bouton ?) et `geometry` (recouvrement des boutons selon la taille de la fenêtre). Ils échouent si un message `resumeMission` quitte la page.
- `--controls` : **contrôles négatifs** (voir plus bas), ≈ 6 min.
- `HARNESS_WAIT=<ms>` : attente maximale de la fin d'une reprise (défaut 300 000).

## Isolation
- Chaque groupe crée un dossier temporaire (`$TMPDIR/myrmind-harness-*`) ; `HOME`, `MYRMIND_HOME` et `MYRMIND_CONFIG_HOME` **du processus** (donc de tout moteur qu'il lance) y pointent. Le groupe `read` vérifie ces trois valeurs.
- Faux fournisseur `scripts/visual-fixture-provider.mjs` sur `127.0.0.1`, port libre ; le script ne consigne que le **nombre** de requêtes. Aucun appel réel, aucun identifiant.
- Fixture `scripts/visual-fixture-suspended.mjs` (refuse un dossier non vide ou sans variables explicites).
- Les données réelles ne sont **jamais lues** : seules leurs dates de modification (`find -printf`) sont relevées avant et après ; une différence fait échouer le groupe.
- Firefox : profil jetable, télémétrie, mises à jour et expériences désactivées, écoute WebDriver BiDi sur `127.0.0.1`. Il reçoit le vrai `HOME` seulement parce que le snap l'exige pour retrouver ses dossiers ; le profil est créé dans `~/snap/firefox/common/myrmind-harness-*` et supprimé à la fin.
- Aucune protection du système n'est modifiée (pas de `--no-sandbox`, pas d'AppArmor).

## Réel et simulé
| Réel | Simulé |
|---|---|
| `vscode/panel.js` et `vscode/memory.js` (gestionnaires, états, historique de conversation) | le module `vscode` (notifications enregistrées ; réponse d'une boîte modale fixée par le test) |
| la page `vscode/media/*` (HTML, CSS, JS, **politique de sécurité de contenu**, servie depuis une origine locale qui joue le rôle de `cspSource`) | l'hôte VS Code, l'iframe de webview, `acquireVsCodeApi` (canal d'échange simple) |
| le moteur `app/cli.mjs` (processus réel lancé par le panneau), le stockage, la configuration jetable | le thème : variables approchant Dark Modern / Light Modern, appliquées par l'API CSSOM |
| la saisie : frappes réelles (`input.performActions`) pour le scénario 8 | les clics : `element.click()` dans la page |

## Scénarios (numéros de `procedure-verification-visuelle-0-6-2.md`)
« Harnais » : exécuté et vérifié ici. « VS Code réel » : **aucun scénario n'a été évalué dans le vrai VS Code** ; la colonne dit ce qui y resterait à voir.
| # | Scénario | Harnais | VS Code réel |
|---|---|---|---|
| 1 | Message « Suspended », motif, aucun mauvais libellé | **validé** (identité de la conversation vérifiée) | non évalué : rendu |
| 2 | Texte de promesse (même mission, aucune garantie sur une opération externe, pas de session distante) | **validé** | non évalué : lisibilité |
| 3 | Bouton unique « Resume this mission » | **validé** | non évalué |
| 4 | Double clic = une seule reprise, pour la bonne conversation et la bonne mission (message reçu par l'hôte) ; bouton désactivé au premier clic | **validé** | non évalué (échanges réels) |
| 5 | Pendant l'exécution : bouton absent, champ d'envoi annonçant le travail (« Comment while it works »), arrêt affiché, nouvelle conversation inactive | **validé**, jugé sur des échantillons pris toutes les 20 ms ; **réserve** : le bouton, déjà désactivé, reste visible 2 à 8 s avant d'être retiré (anomalie 3) | non évalué |
| 6 | Après la reprise : message de suspension disparu, **Completed**, moteur d'accord (`visual-3` terminée, `visual-1`/`visual-2` intactes), 3 requêtes locales, pas de doublon | **validé** | non évalué |
| 7 | Conversation A : deux suspendues, seul le dernier message porte le bouton | **validé** | non évalué |
| 8 | « Resume this mission (recommended) » tapé à la main (frappes réelles) = message ordinaire : aucune reprise, requête d'exécution avec ce texte comme objectif, missions de A toujours suspendues | **validé** | non évalué |
| 9 | Changement de conversation dans la même tâche que le clic : la demande est **soit exécutée pour `visual-3` de B, soit refusée** parce que l'écran a changé (0.6.4 : refusée en pratique, l'ouverture étant plus rapide) ; jamais redirigée ; A intacte ; aucune requête sur une autre mission | **partiel** : même tâche de la page ; l'ordre réel des messages entre l'iframe et l'hôte VS Code peut différer | non évalué |
| 10 | Fermeture et réouverture sur les mêmes données : même texte, un bouton, moteur d'accord | **partiel** : nouvel hôte et nouveau navigateur sur les mêmes dossiers, pas un redémarrage de VS Code (état de l'espace de travail, restauration de la vue) | non évalué |
| 11 | Thèmes clair et sombre | **partiel** : contraste ≥ 4,5 du message et du bouton avec les variables approchées ; captures produites ; le jugement esthétique reste humain | non évalué : thèmes réels |
| 13 | Bouton « Resume this mission » désactivé dès son apparition et sans effet pendant 0,6 s après l'affichage de la conversation (un clic immédiat, y compris un `dispatchEvent`, n'envoie rien) ; activé ensuite (0.6.4) | **validé** | non évalué |
| 12 | Rapport avec guillemets inverses et bloc non fermé : affiché comme du texte, pas de débordement, saisie utilisable | **validé** (le texte vient du résumé du faux fournisseur, via le rendu réel) | non évalué |
| #82 | Menu des permissions : trois niveaux et textes de la source unique ; niveau courant marqué ; consentement refusé = niveau et configuration inchangés ; accepté = enregistré dans la configuration jetable et conservé après rechargement ; abaisser ne demande rien ; le texte du consentement contient l'exigence de plateforme et la limite connue | **validé** | non évalué : boîte de dialogue native, longueur et lisibilité du menu, cohérence avec la page des réglages de VS Code |
| — | Isolation, Settings (seuls `local` et `fk`) | **validé** | — |

## Contrôles négatifs
`--controls` copie les sources **versionnées** (`git archive HEAD`) dans un dossier jetable, y injecte une seule régression, exécute le groupe concerné et exige l'échec du scénario visé :
| Régression injectée | Scénario qui doit échouer |
|---|---|
| plus de protection contre le double clic | 4 |
| toute mission suspendue propose l'action | 7 |
| la suspension est décrite comme « Paused » | 1-3 |
| un niveau plus large sans consentement | #82 |
| l'action reste proposée pendant l'exécution | 5 |
| une phrase tapée est prise pour une demande de reprise | 8 |
| le bouton n'est pas relabellisé « Resuming… » au clic même | 4 |
| un clic dans la première fraction de seconde après l'affichage est pris en compte | 13 |

Résultat de la passe de référence : **8 régressions injectées, 8 détectées** (0.6.4 ; 6 sur 6 avant les deux contrôles ajoutés) (la première version du contrôle sur l'action pendant l'exécution n'a **rien détecté** : l'action est écartée par trois garde-fous indépendants — l'hôte ne la propose pas, la page la masque, la mission n'est plus suspendue — donc en retirer un est équivalente ; le contrôle porte maintenant sur le champ d'envoi, et la note est conservée dans le code).

## Mesures
Trois exécutions indépendantes de la suite complète (13 scénarios), après la dernière modification du harnais : **52, 53 et 52 s, 13 scénarios, 0 échec** (trois exécutions précédentes, avant les derniers ajustements : 54, 62 et 60 s, 0 échec ; la durée de la reprise a varié de 9 à 126 s selon les passes, la plus longue ayant porté une passe à 145 s). Le temps est dominé par la **reprise** réelle d'une mission par le moteur, qui attend des cycles : de 9 s à 126 s selon les passes (plafond 300 s). Instabilité rencontrée puis corrigée : une première version du scénario 5 jugeait l'état de la page à **un instant** et échouait de façon intermittente (la page devient occupée avant que le bouton ne disparaisse) ; elle est jugée sur des échantillons.

## Limites des observations temporelles
- Les échantillons pris toutes les 20 ms (scénario 5) montrent ce que la page affichait **à ces instants** ; ils **ne démontrent pas** l'absence d'un état transitoire incorrect entre deux observations. Ils établissent seulement qu'aucun état incorrect n'a été vu, et que l'action n'a jamais été vue à la fois visible et activée.
- La durée d'une reprise n'est pas bornée par le harnais : le moteur attend des cycles (de 9 à 126 s observées, parfois davantage) ; le plafond (300 s) fait échouer le scénario, il n'est pas une garantie de performance.
- Une réussite dans le harnais est une **validation automatisée** ; ce n'est pas une validation dans le vrai VS Code (voir la recette résiduelle).

## Nettoyage
Une exécution normale ne laisse rien, y compris après un échec de scénario ou d'installation du monde, et après une interruption (Ctrl-C, SIGTERM : le pilote arrête ses groupes, qui libèrent navigateur, profil, serveur local, faux fournisseur et dossier temporaire) : dossier temporaire, profil Firefox, faux fournisseur et navigateur sont arrêtés et supprimés par le processus qui les a lancés. Garanties du pilote (`run.mjs`), prouvées par `node scripts/visual-harness/check-run-robustness.mjs` (local, avec Firefox) : un groupe tué ou terminé anormalement donne un verdict en échec même après des résultats partiels, et le pilote supprime alors ses dossiers et arrête son groupe de processus ; une interruption du pilote ne lance aucun groupe ni contrôle de plus, ne rend aucun verdict (code 130) et ne laisse ni copie du dépôt, ni dossier, ni processus. Le nettoyage d'un groupe mort est terminé avant que le pilote le déclare fini : le pilote ne peut donc pas sortir avant. Limites résiduelles, sans garantie de nettoyage : un SIGKILL du **pilote lui-même** (ses groupes, qui tournent chacun dans leur groupe de processus, continuent alors jusqu'à leur fin ou leur propre nettoyage, et leurs dossiers ne sont pas supprimés par personne), une coupure de courant ou un plantage du système. Le script de vérification n'atteint que les processus de sa propre exécution (par parent et par groupe) et ne compte comme reste que les dossiers de son propre `TMPDIR` et les profils Firefox apparus pendant la vérification qu'aucun processus vivant n'utilise : il ne peut pas prouver l'absence de reste d'une autre instance. Dans les cas non couverts :
- `ls -d "${TMPDIR:-/tmp}"/myrmind-harness-* "${TMPDIR:-/tmp}"/myrmind-control-* ~/snap/firefox/common/myrmind-harness-*` ; ne supprimer que ces dossiers ;
- processus : `pgrep -af 'visual-fixture-provider.mjs 0'` et `pgrep -af 'myrmind-harness-'` (Firefox du harnais) ; n'arrêter que ceux que l'exécution interrompue avait lancés, par leur identifiant ;
- les captures du dossier `myrmind-harness-out/` sont jetables.

## Limites de représentativité
Une réussite ici ne dit rien sur : l'hôte VS Code et l'iframe de webview (ordre des messages, restauration de la vue), les notifications et boîtes modales natives, les thèmes réels et la largeur réelle de la barre latérale, les polices, le clavier réel hors champ de saisie, l'activation de l'extension et la résolution du moteur par `extension.js` (F5). Le moteur est celui du dépôt, lancé par le panneau comme d'ordinaire ; le faux fournisseur répond de manière déterministe. Le harnais n'est pas dans la CI : il dépend de Firefox (snap) et d'un environnement Linux avec écriture dans `~/snap`.

## Ajouter un scénario
1. Le placer dans le groupe de `scripts/visual-harness/groups.mjs` dont le **monde** n'est pas consommé par ce qui précède (une mission suspendue ne se reprend qu'une fois) ; sinon créer un groupe, qui aura son propre monde et tournera en parallèle.
2. **Identité avant action** : ouvrir la conversation par `openConversation` (titre **et** identifiant de conversation tenus par la page) ; vérifier que le message reçu par l'hôte porte les bons identifiants.
3. **Attentes conditionnelles** (`waitFor`), jamais de pause fixe, sauf une courte pause pour laisser passer un événement dont on vérifie ensuite l'**absence**.
4. **Vérifier l'effet**, pas seulement l'absence d'erreur : message vu par l'hôte, état du moteur (`w.state`), nombre de requêtes du faux fournisseur.
5. Ajouter un **contrôle négatif** (`controls` de `run.mjs`) quand le scénario protège une régression précise : sans cela, un test qui ne peut pas échouer passerait inaperçu.
6. Ne rien lire ni écrire hors du monde jetable ; aucun appel réel ; aucune dépendance ajoutée.
7. Ne pas dupliquer ce que la suite unitaire couvre déjà (textes, états purs) : le harnais vérifie ce qui exige la page, le panneau et le moteur ensemble.
