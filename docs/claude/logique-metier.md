# Logique métier

> Détail extrait de `CLAUDE.md` (même numérotation de sections). Le noyau `CLAUDE.md` reste la référence pour les règles non négociables.

## 11. Logique métier

### Menu de la semaine (`src/lib/planificateur/`)

1. **Filtres durs** : recettes validées ; aucun allergène ni régime strict d'un membre ; équipement disponible (gaz, four…) ; temps compatible avec les horaires du jour.
2. **Score** : coût par portion par rapport au budget, saison, usage des produits `useSoon`, variété (pénalité si servie dans les 42 derniers jours, d'autant plus forte que c'est récent, ou ingrédient principal déjà présent dans la semaine), notes de départ, préférences apprises actives. Sans cuisine préférée, les plats ivoiriens et ouest-africains passent un peu avant. Les poids sont des constantes nommées dans `score.ts`.
3. **Composition** : Claude reçoit les 30 meilleures recettes avec leur coût calculé, choisit un repas par créneau, prévoit les restes et rédige l'explication.
4. **Vérification** : aucun allergène, coût total inférieur ou égal au budget, temps respecté chaque jour, aucune recette deux fois dans la semaine (sauf un plat choisi en mode urgence), restes cohérents.
5. **Échec** : Claude recompose avec la raison, deux fois au maximum ; ensuite, le code compose seul à partir des meilleurs scores.
6. **Budget réel** (`panier.ts`) : le budget est comparé au prix des **courses à payer** (paquets entiers, stock déduit), le même calcul que la liste. Le code remplace les plats qui alourdissent le plus les courses jusqu'à tenir dans le budget. Si c'est impossible (placard vide, petit budget), le menu le moins cher est gardé et une note donne le dépassement. Après un changement fait par la famille, le nouveau total est affiché, en rouge s'il dépasse.
7. **Semaine entamée** (`debut.ts`) : un menu préparé en cours de semaine commence au prochain repas, sans courses ni restes pour les jours passés.
8. **Résultat** : menu `draft` avec explication ; à la validation, il devient `active` et la liste de courses est générée.

### Petit déjeuner (`src/lib/planificateur/petit-dejeuner.ts`)

1. **La famille décide** : sucré, salé, les deux ou non. Umi pose la question avant le premier menu (`generateWeekPlan` ne crée rien sans réponse) ; la page Menu la pose aussi. La réponse est une préférence du foyer (`LearnedPreference`, clé `petit-dejeuner`), modifiable à tout moment.
2. **Sept matins** : recettes du créneau `breakfast` étiquetées « sucré » ou « salé », sans allergène ni régime interdit, 30 min au plus en semaine. « Les deux » alterne. Une recette peut revenir, jamais deux jours de suite. Sans recette du goût choisi, l'autre goût est servi, avec une note.
3. **Budget** : le coût compte dans la semaine et dans la liste de courses. Si le budget ne suffit pas, les midis et les soirs sont gardés, sans petit déjeuner, avec une note.

### Entrées, mezzés, accompagnements et desserts

Une recette étiquetée « entrée », « accompagnement » ou « dessert » (`Recipe.tags`) ne fait pas un repas : le code ne la choisit jamais seule à midi ou le soir (menu, remplacement, mode urgence). Les règles sont dans `src/lib/planificateur/accompagnement.ts`.

- **À côté d'un plat** : Umi peut en proposer une avec un repas du menu, ou la famille l'ajoute depuis la page Menu. Elle la garde ou la refuse, et peut la retirer ensuite. Le repas est enregistré avec `PlannedMeal.course` = « à côté ».
- **Vérifications** : allergies et régimes, équipement, 60 min au plus un soir de semaine, budget de la semaine. Son coût s'ajoute à celui du menu et ses ingrédients à la liste de courses.
- **Elle reste à son jour et à son créneau** si le plat principal est déplacé, remplacé ou décalé par le mode urgence.
- Elles restent disponibles dans le catalogue et les menus de fête.

### Liste de courses (`src/lib/courses/`)

1. Additionner les ingrédients des repas du menu, ajustés aux portions, en tenant compte des restes prévus.
2. Retirer les quantités disponibles en stock.
3. Convertir en unités du marché et **arrondir à l'unité supérieure** (1,4 kg de tomates avec 1 tas = 500 g donne 3 tas).
4. Estimer le coût de chaque article avec le prix retenu, puis le total.

### Prix retenu

Médiane des relevés des 90 derniers jours pour l'ingrédient, la ville et le type de lieu. **Tant qu'il y a moins de 3 relevés d'utilisatrices, on utilise en priorité les relevés de l'équipe.** Un relevé (`team` ou `user`) est un prix réellement observé, avec sa source et sa date.

Sans aucun relevé récent, on utilise l'estimation la plus récente de l'équipe (`estimate`), toujours affichée comme estimation (« prix estimé »). Sans relevé ni estimation, l'article est marqué « prix inconnu » et exclu du total, avec un avertissement.

### Où acheter

1. Pour chaque article, choisir le type de lieu le moins cher. Si l'écart est inférieur à 10 %, choisir le lieu où se trouve déjà la majorité de la liste.
2. Sans prix connu : produits frais au marché, produits emballés au supermarché.
3. Pour chaque type de lieu, renvoyer les 3 magasins les plus proches (haversine), depuis la position du téléphone si l'utilisatrice l'accepte, sinon depuis le centre de son quartier. Exclure les magasins fermés quand les horaires sont connus.
4. Lien d'itinéraire : `https://www.google.com/maps/dir/?api=1&destination=<latitude>,<longitude>`.
5. La position du téléphone n'est jamais enregistrée.

### Stock et péremption (`src/lib/stock/`)

- `expiresAt` = date d'achat + durée de conservation de l'ingrédient pour le lieu de rangement.
- À chaque ouverture de l'accueil : les articles à moins de 2 jours de `expiresAt` passent en `useSoon` (pas de tâche planifiée au MVP).
- Repas marqué cuisiné : un mouvement `cooked` par ingrédient ; si le stock est insuffisant, on retire ce qui existe et on ne passe jamais sous zéro.
- Produit jeté : mouvement `thrown` avec l'équivalent en grammes (sert à mesurer le gaspillage).
- Déclarer un achat : les unités du marché propres à l'ingrédient, plus le kg (jamais le g ni le ml) ; une unité d'un autre ingrédient est refusée. 1000 au maximum par article.
- Sur chaque aliment du frigo : **corriger** la quantité (mouvement `correction`, grammes du même signe que la quantité), **retirer** une erreur de saisie (correction à 0, jamais comptée comme gaspillée), **jeté** (mouvement `thrown`, compté dans le gaspillage). Rien n'est effacé ; ces actions sont cachées et refusées en lecture seule.

### Mode urgence (« pas le temps »)

1. Le repas remplacé est **celui du moment**, à l'heure d'Abidjan : avant 12 h le petit déjeuner, de 12 h à 17 h le déjeuner, ensuite le dîner. Recettes faisables **uniquement avec le stock**, dans le temps donné, pour le nombre de personnes, allergènes exclus, et qui se mangent à ce moment.
   - **Déjeuner** : le déjeuner prévu glisse au midi libre suivant, et les suivants avec lui ; les midis de restes ne bougent pas, le dernier déjeuner sans place sort du menu. Des restes ce midi ne sont jamais remplacés (ce serait les jeter). Sans déjeuner prévu aujourd'hui (déjà cuisiné ou absent), l'écran propose directement les plats du dîner. Les midis de fête ne reçoivent jamais un déjeuner ordinaire ; une fête plus tard dans la semaine empêche les dîners de glisser (seul ce soir est remplacé).
   - **Petit déjeuner** : le plat rapide remplace celui de ce matin, ou s'ajoute au menu s'il n'y en a pas, pour que « C'est cuisiné » retire ses ingrédients du stock.
   - Un repas de fête n'est jamais remplacé.
2. 2 ou 3 options classées par rapidité. Si aucune : solution de secours honnête.
3. Après le choix : le plat rapide est servi ce soir et **chaque dîner suivant glisse d'un jour** (le repas prévu ce soir passe au lendemain). Le dernier dîner de la semaine sort du menu (ses ingrédients restent en stock), sauf si l'avant-dernier soir était cuisiné en double : son plat est alors mangé au dernier midi, à la place de son reste, et le dernier dîner est gardé. Les restes suivent leur dîner.
   - S'il y a moins de 3 plats complets, l'écran montre aussi ceux auxquels il manque 1 ou 2 ingrédients, en les nommant ; ils sont ajoutés au message WhatsApp. Umi, dans le chat, ne propose que des plats complets.
   - Le nombre de personnes choisi à l'écran filtre les plats et devient le nombre de portions du repas.
   - Si le plat choisi est déjà prévu plus tard dans la semaine, il échange sa place avec le repas du moment.
   - Sinon, le plat choisi peut déjà être au menu un autre jour : ce qui est faisable tout de suite prime sur la variété. Cette recette reste ensuite acceptée deux fois, pour que la semaine soit toujours modifiable.
4. La semaine décalée est revérifiée (allergies, 60 min maximum un soir de semaine, restes, budget). Si elle ne passe pas, seul le dîner de ce soir est remplacé, avec un message qui le dit.

### Réorganisation du menu par la famille (EF-07)

- **Une seule sorte de changement par demande** : la recette, ou la date et le créneau, ou les portions.
- **Déplacer** : si le créneau visé est pris, les deux repas échangent leur place ; un dîner cuisiné en double emmène son reste au lendemain midi. Un reste ne se déplace pas seul. Un petit déjeuner ne se déplace pas et garde ses portions : seule sa recette se change.
- **Portions** (invités) : un dîner cuisiné en double garde son reste et couvre ses portions et celles du lendemain midi (6 ce soir + 4 demain midi = 10 portions cuisinées).
- Toute modification revérifie la semaine entière avant d'être enregistrée ; un repas déjà cuisiné ne bouge plus.

### Apprentissage

Quand une tendance se confirme (par exemple un plat noté 1 deux fois), `rememberPreference` enregistre une préférence avec une explication lisible. Elle est utilisée dans le score tant qu'elle est active.

### Dépenses (`src/lib/depenses/calcul.ts`)

- Total = achats au marché + commandes Delivery. Une commande annulée n'est jamais comptée.
- Le prix payé n'est pas saisi : un achat est estimé au meilleur prix, comme sur la liste de courses, et affiché avec « ≈ ». Un article décoché annule son achat ; un achat sans prix connu est signalé, jamais inventé.
- Les produits livrés sont comptés avec leur commande, pas une seconde fois comme achats.

### Partage WhatsApp

Texte généré par `src/lib/courses/whatsapp.ts` : titre, articles regroupés par lieu, quantités en unités du marché, total estimé. Lien `https://wa.me/?text=` suivi du texte encodé. L'utilisatrice choisit le destinataire.

