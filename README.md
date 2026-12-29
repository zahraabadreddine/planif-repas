# planif-repas

Agent IA de planification des repas pour les familles en Côte d'Ivoire : menu de la semaine, liste de courses en unités du marché et en FCFA, suivi du stock et mode urgence « pas le temps ».

Projet de Licence 3 Informatique (USJ-CI) · Zahraa Badreddine, Fatima Zreik.

Les règles de développement sont dans [CLAUDE.md](CLAUDE.md), les documents de référence dans [docs/](docs/).

## Le design : Umami

Interface mobile d'abord (360 px) au style « fait main » : papier texturé, écriture manuscrite, coins irréguliers, scotch et punaises. L'agent s'appelle **Umi**. Le style est écrit avec **Tailwind CSS v4** ; le thème (palette, polices, animations) est dans [src/app/globals.css](src/app/globals.css).

| Écran           | Route            | Contenu                                                               |
| --------------- | ---------------- | --------------------------------------------------------------------- |
| Écran d'accueil | `/`              | Frigo animé, entrée dans l'application                                |
| Accueil         | `/accueil`       | Alertes « à consommer vite », repas du jour, accès au menu et au chat |
| Menu            | `/menu`          | Menu de la semaine, midi et soir                                      |
| Courses         | `/courses`       | Liste en ticket de caisse, coût en FCFA, où acheter, partage WhatsApp |
| Stock           | `/stock`         | Produits du frigo et du placard, péremption                           |
| Chat            | `/chat`          | Conversation avec Umi, cartes de proposition Confirmer / Modifier     |
| Urgence         | `/urgence`       | Mode « pas le temps » (plein écran)                                   |
| Recette         | `/recettes/[id]` | Recette pas à pas (plein écran)                                       |
| Delivery        | `/delivery`      | Achat aux points Umami, livraison ou retrait, suivi des commandes     |
| Dépenses        | `/dashboard`     | Achats au marché estimés et commandes Delivery, mois par mois         |
| Administration  | `/admin`         | Catalogue, prix, magasins, utilisateurs, commandes, chauffeurs        |
| Chauffeur       | `/chauffeur`     | Commandes à livrer, adresse du client, paiement                       |

Palette : palme `#344F30`, foret `#13260F`, puce `#411102`, carmin `#9F350B`, sirop `#F47230`, or `#FDD973`, mangue `#F9A11B`, lagon `#8FC1C9`, canard `#2C4A4A`, rose `#F29CB0`, creme `#FFF4DF`.

### Données

Toutes les pages lisent la base PostgreSQL ; il n'y a plus de données simulées. `npx prisma db seed` crée le catalogue (plus de 120 recettes, prix en FCFA), les magasins, les points Delivery et les comptes de test.

| Compte                     | Rôle                                      | Mot de passe (dans `.env`) |
| -------------------------- | ----------------------------------------- | -------------------------- |
| `aminata@umami.test`       | Foyer de démonstration, enfant allergique | `SEEDDEMOPASSWORD`         |
| `test.arachide@umami.test` | Foyer allergique à l'arachide             | `SEEDDEMOPASSWORD`         |
| `test.simple@umami.test`   | Petit foyer sans restriction              | `SEEDDEMOPASSWORD`         |
| `admin@umami.test`         | Administration                            | `SEEDADMINPASSWORD`        |

`npm run demo:reset` efface puis recrée le foyer d'Aminata, avant une démonstration.

### Avec ou sans IA

Umi répond avec Claude (`ANTHROPICAPIKEY`), ou avec Groq en secours (`GROQAPIKEY`). Sans aucune clé, le menu, les courses, le stock et le mode urgence marchent quand même : le menu se prépare avec le bouton « Préparer mon menu ».

## Prérequis

- Node.js (version LTS actuelle) et npm
- PostgreSQL installé en local

## Installation

```bash
git clone https://github.com/zahraabadreddine/planif-repas.git
cd planif-repas
git checkout develop
npm install
cp .env.example .env   # puis remplir les valeurs
npx prisma migrate deploy   # crée les tables
npx prisma db seed          # remplit la base
npm run dev            # http://localhost:3000
```

## Commandes

| Commande                 | Rôle                                       |
| ------------------------ | ------------------------------------------ |
| `npm run dev`            | Lancer l'application en local              |
| `npm run build`          | Vérifier que le projet compile             |
| `npm run lint`           | Vérifier le style (ESLint)                 |
| `npm run format`         | Formater le code (Prettier)                |
| `npx prisma migrate dev` | Appliquer le schéma et créer une migration |
| `npx prisma db seed`     | Remplir la base avec les données de départ |
| `npm test`               | Tests unitaires et d'API (Vitest)          |
| `npx playwright test`    | Parcours complets                          |

## Contribuer

1. `git checkout develop` puis `git pull`
2. Une branche par carte Trello : `feature/…`, `fix/…`, `docs/…`
3. Avant la pull request vers `develop` : `npm run lint`, `npm test` et `npm run build` doivent passer.
