# Identité numérique — guide et limites

## Utilisation

1. Dans Identité numérique, saisissez un Client ID OAuth Web Google de test et connectez Gmail en lecture seule. Outlook reste un parcours distinct utilisant les permissions historiques.
2. Cliquez sur Rechercher mes comptes Gmail (ou Scanner Outlook séparément). Le résultat est une liste de **candidats**, pas une preuve de compte actif.
3. Examinez les indices et confirmez un compte (ou écartez un faux positif). Vous pouvez également ajouter un compte manuellement.
4. Choisissez conserver, sécuriser, migrer, ou fermer. Pour une migration, saisissez la nouvelle adresse, différente de l'ancienne. Affectez une priorité, une échéance et un état. Renseignez manuellement la méthode de connexion (SSO ou mot de passe), le statut MFA, les autorisations et la liste de vérification de sécurité. Ces données ne sont pas détectées automatiquement.
5. Ouvrez le site officiel indépendamment, vérifiez les dépendances, les données, l'abonnement et la récupération. La demande copiée dans le presse-papiers est un modèle, **pas un envoi**. Marquez une demande envoyée ou une action terminée uniquement après vérification.
6. Pour ajouter une autre boîte Gmail, fermez la session locale puis sélectionnez une autre boîte dans la connexion Gmail lecture seule. Les dossiers sont séparés par boîte + domaine d'expéditeur, et une nouvelle recherche ne remplace pas les décisions existantes.
7. Exportez la vue filtrée vers CSV ou les échéances encore ouvertes vers un fichier ICS à importer dans le calendrier de votre choix. Les échéances sont aussi affichées à l'ouverture de l'onglet.

## Automatisation et confidentialité

- Le parcours Gmail dédié demande exactement `gmail.readonly`, avec `include_granted_scopes:false`. Un scope manquant ou supplémentaire est refusé avant toute requête Gmail. Le jeton est uniquement en mémoire, expire, et la déconnexion locale ne révoque aucune autorisation.
- Recherche Gmail de quatre familles d'indices, jusqu'à 300 identifiants de message par famille. Seuls les en-têtes From/Subject et la date sont utilisés. Les identifiants de messages servent à dédupliquer la recherche en mémoire ; ils ne sont pas enregistrés dans l'inventaire.
- Recherche Outlook bornée à 150 résultats par terme, avec déduplication. Elle utilise les permissions existantes ; aucun nouveau scope OAuth n'est demandé.
- Les sujets ne sont pas enregistrés. L'inventaire local conserve seulement nom de service/domaine, adresse de connexion de la boîte, catégories d'indices, dates et décisions. Aucun contenu de message, code, token, mot de passe ni URL extraite d'un message n'y est enregistré.
- Un même service peut avoir plusieurs domaines ou un expéditeur partagé avec d'autres services. L'adresse de la boîte n'est pas nécessairement celle utilisée pour le compte (ex. transferts et alias). Vérifier chaque candidat. Les factures constituent un indice faible ; un compte peut exister sans courriel identifiable.
- L'inventaire est séparé de l'état KV synchronisé. Aucun transfert supplémentaire vers une API tierce n'est déclenché par le nouveau module. Le CSV contient des données privées ; conserver les exports en lieu sûr.
- Les résultats ne sont pas exhaustifs : quantités bornées, recherche linguistique approximative et erreurs partielles possibles. Aucun accès en arrière-plan après fermeture du navigateur, aucune surveillance automatique des comptes Google, aucune récupération de mots de passe compromis.
- Pas de création, fermeture, résiliation, connexion, migration, suppression, révocation réelle ou envoi automatique depuis ce module. Le navigateur automatique historique de désinscription newsletter n'est pas utilisé pour fermer des comptes. Les liens vers les centres de sécurité sont des liens fixes ; aucun lien issu d'un courriel n'est proposé automatiquement dans cet onglet.
- Aucun changement de configuration de production ou de droits requis pour le développement. Le test réel nécessite un client OAuth Web distinct de test, Gmail API activée, utilisateur de test autorisé et l'origine JavaScript exacte de la prévisualisation (sans chemin). Ne pas modifier le client OAuth de production. N'utiliser jamais un secret OAuth, mot de passe ou jeton dans l'interface.
- `identity-check.html` est une page autonome de test : seuls les scripts d'identité et Google Identity Services sont chargés, CSP restrictive, ni stockage local/session, ni synchronisation, ni accès Outlook/legacy, ni résultat individuel. Elle se limite à 30 messages par famille et affiche uniquement les agrégats. Fermer la session localement efface l'affichage et le jeton en mémoire.
- Le parcours scanner historique reste inchangé et possède des autorisations plus larges (Gmail compose, Outlook Mail.ReadWrite/Mail.Send). Il ne faut pas l'utiliser pour le test Gmail lecture seule. Google `gmail.readonly` autorise techniquement la lecture de la boîte ; l'application limite ses appels aux en-têtes via les paramètres de format/champs. Aucun test réel ne prouve une absence de vulnérabilité globale.

## Tests

```sh
npm test
# Test navigateur optionnel avec Playwright/Chromium installé :
node tests/browser-smoke.mjs
```

Le smoke test utilise uniquement des données et API simulées. Le workflow GitHub Actions lance les tests unitaires, les vérifications syntaxiques et le test navigateur sans déployer.
