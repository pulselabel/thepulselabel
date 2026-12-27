# Pulse Label — site v3 (refonte)

Site statique généré par `build.mjs` (aucune dépendance à installer), hébergé sur Vercel,
édité depuis une interface de publication (`/admin`, Sveltia CMS) reliée à ce dépôt GitHub.

## Comment ça marche

1. Vous modifiez une attraction, un parc ou un article dans `/admin`.
2. L'enregistrement crée un commit sur GitHub.
3. Vercel lance `node build.mjs` et met le site à jour en 1 à 2 minutes.

Si un contenu est invalide (parc inexistant, note hors de 0–20, JSON cassé), la construction
s'arrête avec un message clair et **le site en ligne reste inchangé**. Le message est visible
dans Vercel > Deployments > (le déploiement en échec) > Build Logs.

## Arborescence

| Dossier / fichier | Rôle |
|---|---|
| `content/attractions/*.json` | une fiche par attraction (nom du fichier = adresse de la page) |
| `content/parcs/*.json` | un fichier par parc |
| `content/articles/*.json` | un fichier par article |
| `pages/*.html` | pages fixes : méthode, contact, mentions légales, charte, 404 |
| `site.config.json` | nom du site, adresse, barème XP, Tiers, badges, types, zones, rubriques |
| `build.mjs` | générateur du site (écrit `dist/`) |
| `assets/` | CSS, JavaScript, images ; `assets/uploads/` reçoit les images envoyées depuis `/admin` |
| `admin/` | interface de publication (`config.yml` décrit les champs) |
| `lib/marked.esm.js` | conversion Markdown → HTML (marked v18, licence MIT, copié tel quel) |

## Le barème XP

Chaque critère est noté de 0 à 20 (au demi-point) dans `/admin`. Points maximum :
Sensations 2 500 · Immersion 2 500 · Technicité 2 000 · Qualité globale 1 500 · Impact 1 500 = 10 000 XP.
Total arrondi à 50 XP. Tiers : Legendary ≥ 9 200 · Ultimate ≥ 8 000 · Signature ≥ 6 500 ·
Spark ≥ 5 000 · Rise ≥ 3 000 · Dead Zone en dessous. Tout se règle dans `site.config.json`.

Tant que les cinq critères ne sont pas remplis, l'ancienne note sur 20 (`legacy_score`) est
convertie à l'identique (×500) et affichée « provisoire ». Les badges s'affichent sans ajouter d'XP.

## Notes à venir (lancement)

`"scores_live": false` dans `site.config.json` masque tous les scores, Tiers et rangs : fiches et
classement affichent « Note à venir » avec le message `coming_message`. Les fiches sans note ni
texte ne sont pas indexées par Google tant que c'est le cas. Pour publier les notes : `true`.

## Brouillons et aperçus

- Case « Publiée » décochée = brouillon.
- Les **aperçus Vercel** (toute branche autre que la production) affichent les brouillons, avec un
  bandeau « Aperçu de travail », et interdisent l'indexation (`robots.txt` bloquant).
- Le **site de production** n'affiche que les contenus publiés.

## Tester sur votre ordinateur (facultatif)

    node build.mjs --drafts     # Node 20 ou plus
    npx serve dist              # puis ouvrir l'adresse indiquée

## Interface de publication : première connexion

1. Ouvrir `https://<adresse de l'aperçu ou du site>/admin`.
2. Choisir la connexion par **jeton d'accès** GitHub (« Sign in with token ») :
   GitHub > Settings > Developer settings > Personal access tokens > Fine-grained tokens >
   Generate new token ; *Repository access* : uniquement `pulselabel/thepulselabel` ;
   *Permissions* : **Contents : Read and write**. Durée : 90 jours conseillés.
3. Coller le jeton. Il reste dans votre navigateur ; ne le partagez jamais.

La branche éditée est réglée dans `admin/config.yml` (`branch: main`) : chaque enregistrement
est mis en ligne sur le site public en 1 à 2 minutes.

## Formulaire de contact

Web3Forms : renseigner `WEB3FORMS_ACCESS_KEY` dans `assets/js/config.js` (clé publique).
Sans clé, le bouton ouvre la messagerie du visiteur avec un message pré-rempli.

## Changer de nom (site, score, domaine)

Tout se règle dans `site.config.json` :

| Clé | Rôle | Valeur actuelle |
|---|---|---|
| `name` | nom du site | Pulse Label |
| `score_name` | nom complet du score | Pulse Score Attraction |
| `score_short` | nom court (menu de tri) | Pulse Score |
| `grid_name` | nom de la grille (page Méthode) | grille Pulse |
| `url` | adresse du site (liens, plan du site, partage) | https://thepulselabel.com |
| `contact` | e-mail de contact | contact@thepulselabel.com |
| `instagram` | compte Instagram | @thepulsescore |

Les pages fixes (`pages/*.html`) utilisent des repères remplacés à la construction :
`{{site}}`, `{{score}}`, `{{grid}}`, `{{email}}`, `{{domain}}`, `{{instagram}}`, `{{instagram_url}}`.
Gardez-les si vous modifiez ces pages.

Ne changent pas automatiquement : les articles déjà écrits, le logo (`assets/img/`), le titre de
`admin/index.html`, `site_url` et `display_url` dans `admin/config.yml`. Côté Vercel : ajouter le
nouveau domaine (Settings > Domains) et garder l'ancien en redirection 301.

## Règles de vocabulaire (protection juridique)

La méthode et la charte présentent le Pulse Score Attraction comme une **opinion datée**.
Pour rester cohérent dans vos futurs textes (réseaux sociaux, presse, nouvelles pages) :

- dire « Pulse Score Attraction », « Tier », « avis », « selon Pulse Label » ; éviter « norme »,
  « officiel », « certifié », « référence internationale » ;
- ne pas écrire « Pulse Label™ » ni « marque » tant qu'aucune marque n'est déposée ;
- ne jamais associer un Tier bas à la sécurité (« dangereuse », « défaillante ») ;
- remplir « Date d’évaluation » pour chaque note et « Transparence » en cas d’invitation ;
- ne promettre que ce qui est fait pour toutes les attractions (nombre de passages, fréquence).

## Slogan

Le slogan « Every attraction has a score. » (`tagline` dans site.config.json) est la signature du site : il reste en anglais et ne se modifie jamais.
