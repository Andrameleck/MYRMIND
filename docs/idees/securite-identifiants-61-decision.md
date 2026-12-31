# #61 — Note de décision : quelle protection mettre en œuvre (31 décembre 2026)

Statut : **ouverte, en attente d'arbitrage**. Aucune modification du moteur. Faits : `securite-identifiants-61-f2-resultats.md`.

## 1. Situation

En `native` et `hybrid`, les commandes du modèle tournent dans la même enceinte que le client, qui détient la connexion pendant l'appel : Claude reçoit une copie prêtée le temps de l'appel (#131), Codex le fichier `auth.json` monté en écriture. L'interface et la documentation déclarent ce risque (#132). Rien ne l'isole.

## 2. Options

| Option | Ce qu'elle retire | Abonnement | Clé d'API | Coût et réserves | État |
|---|---|---|---|---|---|
| **A. S2b, Claude** : `Bash` seul, relayé vers l'enceinte d'outil (combinaison testée : résultats §4, sans les options de permission du moteur) | le fichier de connexion de la vue des outils, sur les chemins essayés | a priori oui (le client et sa connexion ne changent pas ; **non essayé**) | oui | perte de `Read`, `Edit`, `Write`, `Glob`, `Grep` et des outils web ; superviseur à écrire ; variable à revérifier à chaque version ; projet partagé à durcir | insertion observée, imposée pour les chemins essayés |
| **B. S2b, Codex** : environnement `exec-server` | idem, si l'exécution y fonctionne | a priori oui (**non essayé**) | oui | interface expérimentale ; `notify` reste côté client ; exige que l'enceinte B remplace le bac à sable interne | **non établie** : aucun outil n'y a tourné |
| **C. S1** : relais, le client n'a qu'un jeton factice | le secret sort entièrement de l'enceinte | Claude : paraît exclu par les conditions ; Codex : non essayé | oui | relais et TLS à écrire ; les commandes du modèle peuvent encore **utiliser** le relais pendant l'appel, sans lire la clé | compatibilité URL locale + jeton factice observée |
| **D. `managed` seul** dès qu'une connexion réelle est en jeu | plus aucune commande du modèle | oui | oui | perte des modalités outillées ; décision de produit | disponible |
| **E. Limite déclarée** (état actuel) | rien | — | — | risque porté par la personne, informée | en place |

Aucune option ne traite la question des conditions d'utilisation sur la copie de connexion Claude (résultats §8) : elle est distincte et reste à examiner.

## 3. Recommandation

1. **Maintenant : E**, sans changement. Aucune isolation n'est prête à être annoncée.
2. **Claude : préparer A** si la perte des outils `Read`/`Edit`/`Write` en échange de l'isolation est acceptable. C'est la seule voie essayée qui ne dépende pas d'une clé d'API. Avant toute annonce : essai intégré au moteur, avec ses options exactes (non testées avec `--tools Bash`), avec les critères « outil en B », « `Read` indisponible », « superviseur absent = refus », « version non vérifiée = refus ».
3. **Codex : un essai supplémentaire serait nécessaire avant de choisir**, avec le bac à sable interne désactivé **à l'intérieur de B**, B en tenant lieu comme l'enceinte du moteur aujourd'hui. Sans cet essai, B n'est pas une option.
4. **S1 plus tard**, seulement pour les clés d'API, si un tel usage devient réel.
5. **D** reste le repli si aucune des voies ci-dessus n'est retenue et que le risque n'est plus jugé acceptable (notamment avant une publication publique).

## 4. Arbitrages rendus le 31 décembre 2026

- Aucun nouvel essai Codex pour l'instant : l'option B reste non établie.
- Le prêt de connexion Claude est examiné avant toute nouvelle publication Marketplace ; le résultat est consigné dans #61.
- #61 reste ouverte : la protection à mettre en œuvre (A, D ou E) n'est pas choisie. E est l'état en place.
