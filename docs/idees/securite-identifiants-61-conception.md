# Isolement des identifiants des fournisseurs : note de conception (#61)

État : **note de conception, aucune modification du moteur**. Rien de ce qui suit n'a été essayé avec une vraie connexion ni un vrai fournisseur ; les propriétés des clients (Codex, Claude Code) sont des **hypothèses à vérifier** (colonne « à vérifier »), et la vérification avec un client authentifié est interdite à ce stade. P1a reste bloquée.

## 1. Rappel du risque (caractérisé avec des secrets sentinelles, voir #61)

Dans les modalités outillées (`native`, `hybrid`), le fichier de connexion du client est lisible, copiable et affichable par les commandes lancées à la demande du modèle (même utilisateur système), et l'environnement du processus client l'est aussi. Le réseau général est fermé (le proxy n'accepte que des hôtes listés) : l'exfiltration directe est écartée, mais le secret peut sortir **indirectement** : réponse du modèle, fichier du projet, diff, journal (masqué par forme seulement), session conservée, sauvegarde. La modalité `managed` (sans outils) n'est pas concernée.

Deux responsabilités à distinguer : le **client** décide ce que le modèle peut faire par ses outils ; **MYRMIND** décide ce que le client voit (fichiers, variables, réseau) et ce qui est conservé ou transmis ensuite. MYRMIND ne peut pas garantir une isolation que le client ne lui laisse pas construire ; il peut en revanche ne jamais placer un secret à la portée d'une commande du modèle.

## 2. Cible

**Séparer le processus client authentifié des outils exécutés à la demande du modèle** : le premier détient le secret et parle au fournisseur ; les seconds s'exécutent sans pouvoir le lire, le copier, l'afficher ni le déduire de leur environnement. Les masques, hooks et détections sont des protections **complémentaires**, jamais une preuve d'isolation.

## 3. Pistes étudiées

| # | Piste | Principe | Protège de | Ne protège pas de | À vérifier (client réel) | Portabilité |
|---|---|---|---|---|---|---|
| S1 | **Mandataire d'authentification** | Le secret reste hors de l'enceinte, dans un mandataire de l'hôte qui ajoute l'en-tête d'autorisation ; le client dans l'enceinte ne détient qu'un jeton leurre. | lecture, copie, affichage, environnement : il n'y a rien à lire | un client qui refuse un jeton factice ou un point d'accès réécrit ; des crédentiels de session renvoyés par le fournisseur dans une réponse | le client accepte-t-il une connexion factice, une URL de base réécrite, un certificat de confiance supplémentaire ? Les connexions par abonnement l'autorisent-elles ? | Linux (mandataire déjà présent) ; macOS/Windows : à étudier ; dépend du client |
| S2 | **Deux enceintes imbriquées** | Le client reste dans l'enceinte extérieure avec ses identifiants ; les commandes du modèle s'exécutent dans une enceinte intérieure sans accès au chemin des identifiants (interdiction de lecture) et sans leur environnement. | lecture et copie de fichiers, environnement | tout ce qui lit la mémoire du client (même utilisateur : `/proc`) si l'enceinte intérieure ne le masque pas ; une enceinte intérieure absente ou désactivée par le client | Codex : politique d'enceinte pour les commandes générées par le modèle (`--sandbox`, sous-commande `sandbox`) fonctionne-t-elle **dans** notre enceinte (espaces de noms imbriqués) ? Claude Code : isolation des commandes shell, règles d'interdiction de lecture, réseau | Linux d'abord ; mécanismes différents selon le client et le système |
| S3 | **Séparation par identité système** | Le client s'exécute sous une autre identité (ou un espace de noms utilisateur distinct) que les commandes du modèle ; le fichier d'identifiants n'appartient qu'au client. | lecture directe, `/proc/<pid>/environ` | un client qui exécute lui-même les commandes sous son identité | le client permet-il d'exécuter ses outils sous une autre identité ? (probablement non sans intermédiaire) | Linux ; lourd à installer |
| S4 | **Jeton éphémère et non conservé** | Copier le strict nécessaire pour la durée d'un appel, dans un espace temporaire détruit ensuite ; ne rien conserver dans `~/.local/share/myrmind/clients/<agent>`. | persistance, sauvegardes, sessions conservées | lecture pendant l'appel | le client rafraîchit-il le jeton en l'écrivant ? (la copie éphémère ne doit pas faire perdre un renouvellement ; à gérer sans toucher `~/.codex`/`~/.claude`) | tous systèmes |
| S5 | **Suppression des outils** | Pour les tâches qui n'en exigent pas : `managed`. | tout le risque d'outil | rien ; la capacité est réduite | sans objet | tous |
| S6 | **Détection et masquage** | Masquer par forme dans les journaux (déjà fait), chercher les secrets dans les artefacts avant tout partage, hooks avant consignation, jetons-pièges. | fuite par un journal ou un export, signalement | un secret reformaté, découpé ou encodé | sans objet | tous |

Conséquences de MCP (futur) : un serveur MCP lancé dans la même enceinte verrait les identifiants du client ; il doit s'exécuter **hors** de l'enceinte du client, avec ses propres références de secrets, jamais celles du client, et ses sorties traitées comme non fiables. Même famille que #18 (sauvegardes) : une référence plutôt qu'un secret en clair.

## 4. Ordre d'étude recommandé

1. **S2 et S1** sont les seules pistes qui retirent le secret de la portée des commandes du modèle ; S2 s'appuie sur les protections propres des clients (à vérifier ; compatibilité avec notre enceinte), S1 sur notre mandataire (à vérifier : acceptation d'une connexion factice).
2. **S4** est un durcissement peu coûteux et indépendant (aucune persistance de secret) ; il ne remplace pas S1 ou S2.
3. **S6** est complémentaire et déjà partiellement en place.
4. **S5** reste le recours : décision de produit, pas de sécurité par construction.

## 5. Vérifications possibles sans connexion ni appel réel

Avec des identifiants fictifs et des secrets sentinelles seulement : (a) l'enceinte d'un client fonctionne-t-elle imbriquée dans la nôtre (commande de bac à sable du client, sans modèle) ? (b) une règle d'interdiction de lecture sur un chemin sentinelle est-elle appliquée à une commande lancée dans cette enceinte ? (c) un mandataire d'injection d'en-tête, face à un faux fournisseur local, transmet-il l'en-tête sans que le client dans l'enceinte ne le voie ? Ce qui exige un client authentifié (acceptation d'un jeton leurre, comportement réel des protections) reste à vérifier plus tard et n'est pas autorisé.

## 6. Décisions à prendre avant toute modification

- Piste(s) retenue(s) pour une implémentation et ordre ; critère de réussite (rejouer la caractérisation sentinelle : la lecture, la copie, l'affichage et l'environnement doivent échouer) ; effet sur les données de l'utilisateur (aucun fichier existant déplacé ou supprimé ; les anciennes copies d'identifiants conservées dans `~/.local/share/myrmind/clients/<agent>` sont à traiter par une migration contrôlée, jamais supprimées sans décision).
- **Publication** : la finalisation fonctionnelle de la 0.6.0 est distincte de son autorisation de publication publique. Le risque #61 devra faire l'objet d'une **décision explicite** avant toute publication Marketplace ou release publique.
