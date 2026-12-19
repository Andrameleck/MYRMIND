# Origine des échecs dans les revendications (issue #3)

`checkClaim` (échec d'une vérification du moteur) et `failureClaim` (refus d'une livraison) disent désormais d'où vient l'échec, pour qu'une mission suivante ne prenne pas un échec d'environnement (ex. `localhost` non résolu) pour un défaut du code.

- **Texte** : `Origin: product (established).`, `Origin: environment (established).`, ou `Origin: not established.`. Seule une origine `established` ou `judged` et différente de `unknown` est affirmée ; une origine inconnue ou incertaine (même « product » soupçonné) est dite *non établie*.
- **Conditions** : `origin`, `certainty`, `signature` (valeurs brutes, jamais perdues). Un succès n'a pas d'origine et ses conditions ne changent pas.
- **Sources** : `check.recorded` pour les vérifications du moteur ; pour un refus : le diagnostic de la boucle (`loop.decided`) ou l'origine attribuée au verdict (mêmes règles que les observations, `docs/observations-competence.md`) — un refus de revue non argumenté reste « non établi ».
- **Anciennes revendications** : sans ces champs, lues comme « non établie » (`originOfClaim`) ; aucune migration, le texte ancien est conservé.
- **Déduplication** : le nom d'une revendication reste `(mission, tâche, révision)` ; un deuxième échec de la même révision ne crée pas de deuxième revendication. Des conditions d'origine différentes ne sont pas contradictoires entre elles (règle de compatibilité des conditions inchangée).

Limite : la revendication d'une révision porte l'origine de la première vérification échouée ; les suivantes sont dans le journal (`check.recorded`).
