# Désabo v2 — déploiement Cloudflare

Site (dossier `public/`) + Worker (`src/worker.js`) qui ajoute : synchro entre appareils (KV),
désinscription 1 clic côté serveur, navigateur automatique (Browser Run) et protection par Cloudflare Access.
Sans le Worker, le site marche quand même (mode statique, données dans le navigateur).

## 1a. Déployer sur Cloudflare Pages (desabo.pages.dev)
Pages → desabo → Settings → **Builds & deployments** → Edit :
- Framework preset : **None**
- Build command : *(vide)*
- **Build output directory : `public`**  ← sans ça, erreur 404
- Root directory : *(vide)*
Puis Deployments → **Retry deployment**.

Le dossier `functions/` ajoute automatiquement les routes `/api` (synchro, désinscription 1 clic serveur).
Pour la synchro : Settings → **Bindings** → Add → KV namespace → nom de variable **`KV`** → choisis/crée `DESABO`.
Le navigateur automatique (Browser Run) n'est disponible qu'en mode Worker (1b).

## 1b. Ou déployer en Worker (toutes les fonctions, dont le navigateur automatique)
```bash
cd desabo2
npm install
npx wrangler login
npx wrangler kv namespace create DESABO     # copie l'id affiché
# colle-le dans wrangler.jsonc à la place de REMPLACE_PAR_ID_KV
npx wrangler deploy
```
Adresse obtenue : `https://desabo.<ton-sous-domaine>.workers.dev`

## 2. Protéger avec Cloudflare Access (obligatoire pour activer les fonctions serveur)
Tant qu'Access n'est pas en place, les routes `/api/*` répondent 401 (variable `REQUIRE_ACCESS=true`).

Option rapide : dashboard → Workers & Pages → desabo → Settings → Domains & Routes → workers.dev → **Enable Cloudflare Access**.
Puis Zero Trust → Access → Applications → desabo → Policies : *Allow* → *Emails* → `shmouel6@gmail.com`.

Option classique : Zero Trust → Access → Applications → Add → Self-hosted → domaine `desabo.<sous-domaine>.workers.dev` → même policy.

Connexion : code à usage unique reçu par mail (One-time PIN), valable selon la durée de session choisie.

## 3. Google (Gmail)
console.cloud.google.com → ton projet :
- **Audience → Test users** : ajoute `shmouel6@gmail.com` (corrige l'erreur 403 access_denied)
- **Clients → ton client Web → Authorized JavaScript origins** : `https://desabo.<sous-domaine>.workers.dev`
- Colle le Client ID dans l'onglet **Réglages** du site.

Permissions demandées au fil de l'usage :
| Permission | Quand |
|---|---|
| gmail.readonly + gmail.compose | connexion (lecture, brouillons, mails de désinscription) |
| gmail.modify | « Nettoyer » (archive / corbeille) |
| gmail.settings.basic | « Bloquer » (filtre → corbeille) |

## 4. Microsoft (Outlook, Hotmail, 365) — optionnel
entra.microsoft.com → App registrations → New registration
- Comptes : *toute organisation + comptes Microsoft personnels*
- Redirect URI : **Single-page application** → `https://desabo.<sous-domaine>.workers.dev/`
- Copie l'**Application (client) ID** dans Réglages.
Permissions : Mail.ReadWrite, Mail.Send (+ MailboxSettings.ReadWrite pour « Bloquer »).

## 5. Browser Run (navigateur automatique)
Activé par la ligne `"browser"` de wrangler.jsonc. Le quota gratuit est limité : il sert seulement
aux désinscriptions qui demandent une page web (les 1-clic et mailto n'en consomment pas).

## Ce que fait chaque onglet
1. **Scanner** — Gmail + Outlook, jusqu'à « tout scanner », désinscription en masse (1 clic → mail → navigateur auto → lien manuel), nettoyage.
2. **Relevé** — import Excel/CSV Isracard, Bank Yahav ou autre ; détection des prélèvements récurrents (mensuel / annuel / hebdo).
3. **Abonnements payants** — catalogue de services avec liens de résiliation et prix.
4. **Échéances** — fins d'essai et renouvellements détectés dans les mails, alerte J-7, ajout Google Agenda.
5. **Mails** — modèles FR / HE / EN (loi israélienne 13ד), brouillon Gmail ou Outlook.
6. **Suivi** — coût mensuel / annuel, économies cumulées, vérification « t'écrit encore ? » + blocage.
7. **Réglages** — Client IDs, taux de change, statut synchro.
8. **Outils & droit**.

## Sécurité
- Les tokens Google / Microsoft restent dans le navigateur (jamais envoyés au Worker).
- Le KV stocke : expéditeurs, statuts, relevé (18 derniers mois), réglages — clé = ton email Access.
- `/api/unsub` et `/api/browser-unsub` refusent les URL non-https, les IP brutes et les noms internes.
