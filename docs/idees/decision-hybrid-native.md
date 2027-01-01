# Hybrid et Native : faut-il les faire revenir ? (#149)

Note de décision, 1er janvier 2027. Proposition : **conserver l'exécution unique**. La réintroduction n'est pas dans #149.

## Ce qui manque avec l'exécution unique

| Usage | Exécution MYRMIND | Perte |
|---|---|---|
| Lire | fichiers nommés par le modèle, dans une liste du projet | petite |
| Chercher dans le projet | aucune opération | **réelle** sur un grand projet |
| Modifier | fichiers complets, dans les limites de la tâche | coût en jetons sur les gros fichiers |
| Commandes | une vérification par réponse, sur une copie, sans réseau | **réelle** : pas de boucle essai-correction dans un appel |
| Images jointes | nommées, non lues | **réelle** (seul Native les lisait) |

Les accès par clé d'API n'ont jamais eu Hybrid ni Native. Depuis 0.6.15, Claude par abonnement est fermé et Codex limité à Managed : #149 ne retire donc rien qu'une version publique récente proposait.

## Bénéfice possible, non mesuré

Les outils propres à un client pourraient demander moins d'appels et de jetons sur une tâche exploratoire. Aucune mesure ne le montre pour MYRMIND (#58).

## Conditions d'un retour

1. L'identifiant du client est hors de portée de ses outils (#61), vérifié sur une session réelle.
2. Les profils sont appliqués à chaque action du client, ou la modalité est indisponible sous Plan et Ask.
3. Un changement de modèle ne dépend pas de la session distante du client.
4. Un gain mesuré justifie une seconde voie.

À privilégier d'abord, sans outils de client : une opération de recherche dans le moteur, puis la lecture d'images.

## Décision attendue

Retirer le code des voies Hybrid et Native du moteur, ou le garder inactif jusqu'à #61.
