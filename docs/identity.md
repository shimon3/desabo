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

## Importer des recommandations et valider un groupe

1. Scanner la boîte en lecture seule dans le même navigateur. L'import ne crée jamais de dossiers à partir d'un fichier et ne rapproche qu'une paire exacte boîte + domaine déjà présente.
2. Choisir un CSV classé UTF-8 (virgule, en-tête `domain,mailbox,categorie_proposee,action_proposee,priorite_proposee`, colonnes supplémentaires tolérées). Les catégories de classement prises en charge sont les sept catégories du fichier de recommandations Désabo. Le fichier est limité à 2 Mio / 2 000 enregistrements. Les doublons exacts et commandes de fermeture ou suppression sont refusés. Les données libres, anciens états, adresses cibles, méthodes de connexion et décisions du CSV ne sont ni appliqués ni stockés.
3. Vérifier la prévisualisation : lignes correspondantes, décisions protégées, recommandations déjà importées, dossiers absents, groupes potentiels de services. Ces groupes sont des indices et ne sont jamais fusionnés automatiquement. Confirmer l'import pour ajouter uniquement les recommandations locales aux candidats intacts.
4. Filtrer par recommandation et sélectionner les dossiers éligibles de la vue. Valider la sélection ouvre une confirmation. Les seuls plans groupés autorisés sont conserver, sécuriser ou migrer. Pour une migration, fournir une nouvelle adresse commune qui diffère de toutes les boîtes sélectionnées à migrer. Les comptes restent au stade candidat, à confirmer individuellement.
5. Le plan groupé ne change aucune permission, ne supprime ni n'envoie aucun message, ne résilie aucun service et ne marque aucune action comme terminée. Une décision déjà enregistrée, même manuelle, n'est jamais écrasée par l'import ou la validation groupée. Si l'inventaire change entre la prévisualisation et la validation, recommencer la sélection. Les recommandations sont persistées uniquement sous forme de catégories, actions et priorités connues dans l'inventaire local.
6. Les recommandations de facturation, de doublon potentiel et de fermeture à envisager restent des pistes à examiner. Vérifier chaque compte sur le service officiel avant toute action réelle.

## Parcours de traitement assisté (FR/HE)

- Filtre la vue puis clique sur **Ouvrir le prochain dossier**. Le parcours respecte le tri local et ne sélectionne pas les dossiers terminés ou écartés. Dans la fiche, **Enregistrer et suivant** enregistre seulement les champs locaux puis ouvre le dossier suivant de la même vue, sans confirmer implicitement l’existence d’un compte.
- Les guides et portails sont un petit catalogue fixe maintenu dans `identity-assist.js`, issu de documentations officielles vérifiées le 24/12/2026. Les alias sont identifiés par égalité exacte du domaine ; l’identité du compte reste à vérifier. Les liens sont ouverts uniquement sur clic volontaire, sans adresse de boîte ou jeton dans l’URL, dans un nouvel onglet sans opener/referrer. Aucun domaine inconnu issu d'un e-mail ou CSV ne devient un lien cliquable. Les documents peuvent évoluer ; revalider les liens avant d'étendre le catalogue.
- **Examiner les groupes possibles** liste seulement les alias connus d’un même service dans la même boîte et dans la vue actuelle. Aucune fusion, suppression, confirmation ou décision groupée implicite.
- **Résilier un abonnement** est une action locale individuelle, distincte de la fermeture du compte. Les recommandations CSV et la validation groupée ne peuvent pas sélectionner cette action. La fin exige une confirmation manuelle et la vérification de la facturation. Le modèle de renseignements ne demande aucune résiliation ou modification ; il est copié uniquement à la demande. Ne suppose pas qu’une facture prouve un abonnement actif. Vérifie les effets sur les ressources et projets avant tout changement réel.
- Le stockage local conserve la même clé et le même schéma compatible avec les dossiers existants (nouvelle valeur d'action facultative). Les modifications d'une fiche sont refusées si l’inventaire a changé depuis son ouverture. Aucun OAuth, API de fournisseur ou automatisme de newsletter n’est utilisé par cette assistance.
- Sources du catalogue : URL fixes et liste complète dans `identity-assist.js` ; guides de migration quand ils existent, sinon documentation générale ou assistance officielle. Les liens de facturation ne prouvent pas qu’un changement d’adresse de connexion soit possible. Pour SendPulse, le portail officiel et les guides de facturation sont disponibles ; la procédure exacte de changement de l’adresse de connexion n’a pas été confirmée, donc Désabo n'invente pas de chemin ni de formulaire de migration.

## Tri groupé autonome, sans CSV ni assistant

- Utilise les filtres de l'inventaire, puis **Trier plusieurs dossiers**. Le tri est disponible même lorsque les candidats proviennent directement de Gmail/Outlook, sans import de classification.
- Dans la fenêtre, choisis une règle commune pour les dossiers de la vue et clique sur **Appliquer à toutes les lignes**, puis ajuste seulement les exceptions (conserver, examiner si inutilisé, vérifier l'abonnement, laisser sans décision). La règle ne s'applique ni aux lignes hors filtre, ni aux dossiers critiques, services connus sensibles, recommandations de sécurité et décisions antérieures. Sans règle ou choix explicite, rien ne change.
- Vérifie les totaux de chaque décision, coche la confirmation locale et enregistre. Les comptes restent candidats ; les deux actions d'examen ne peuvent pas être marquées comme demande envoyée ou terminée. Une nouvelle décision protégée, un changement de filtre ou d'inventaire depuis la prévisualisation fait échouer tout le lot.
- Aucune fermeture, résiliation, migration, révocation, connexion, transmission de données ou autre action externe n'est exécutée par ce tri. Pour une action réelle, passer par la fiche individuelle et le service officiel. Les connexions et projets sensibles ne sont jamais affectés par une règle groupée.
