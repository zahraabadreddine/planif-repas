// Remplit la base avec les données de départ (npx prisma db seed) : catalogue, quartiers,
// magasins, comptes et foyers de test.
// Peut être relancé sans erreur : chaque élément est retrouvé puis mis à jour, ou créé ;
// les prix de l'équipe sont remplacés à chaque passage ; un compte déjà présent n'est pas modifié.

import { PrismaClient } from "@prisma/client";
import {
  ingredientsDepart,
  recettesDepart,
  relevesDepart,
  unitesGeneriques,
  type IngredientDepart,
  type RecetteDepart,
} from "./donnees-depart.ts";
import { compteAdmin, compteAminata, comptesTest } from "./donnees-foyers.ts";
import { DOUBLONS, ingredientsIa, recettesIa } from "./recettes-ia.ts";
import { afficherResultat, enregistrerCompte, enregistrerQuartiersEtMagasins } from "./foyers.ts";

const ville = "Abidjan";

const prisma = new PrismaClient();

/** Retrouve ou crée une unité (générique si ingredientId vaut null). */
async function enregistrerUnite(ingredientId: string | null, label: string, grams: number) {
  const existante = await prisma.marketUnit.findFirst({ where: { ingredientId, label } });
  if (existante) {
    return prisma.marketUnit.update({
      where: { id: existante.id },
      data: { gramsEquivalent: grams },
    });
  }
  return prisma.marketUnit.create({ data: { ingredientId, label, gramsEquivalent: grams } });
}

/** Identifiant d'unité retrouvé par son libellé (« tas », « kg »…). */
type UnitesParLabel = Map<string, string>;

async function enregistrerIngredient(ingredient: IngredientDepart, generiques: UnitesParLabel) {
  const champs = {
    category: ingredient.category,
    allergens: ingredient.allergens,
    shelfLifeDays: ingredient.shelfLifeDays,
    seasonalMonths: ingredient.seasonalMonths,
    storageTip: ingredient.storageTip ?? null,
  };
  const { id } = await prisma.ingredient.upsert({
    where: { name: ingredient.name },
    update: champs,
    create: { name: ingredient.name, ...champs },
  });

  const unites: UnitesParLabel = new Map(generiques);
  for (const unite of ingredient.units) {
    const enregistree = await enregistrerUnite(id, unite.label, unite.grams);
    unites.set(unite.label, enregistree.id);
  }

  await prisma.ingredient.update({
    where: { id },
    data: { defaultUnitId: unites.get(ingredient.defaultUnit) },
  });

  // Estimations et relevés réels ; les anciens prix de l'équipe ont été retirés avant.
  const prix = [...ingredient.prices, ...(relevesDepart[ingredient.name] ?? [])];
  await prisma.price.createMany({
    data: prix.map((p) => ({
      ingredientId: id,
      unitId: unites.get(p.unit)!,
      priceFcfa: p.priceFcfa,
      placeType: p.placeType,
      city: ville,
      source: p.source,
      observedAt: new Date(`${p.observedAt}T12:00:00Z`),
    })),
  });

  return { id, unites };
}

/**
 * Retire les prix de l'équipe (relevés et estimations, sans magasin) pour les réécrire depuis
 * donnees-depart.ts. Les prix déclarés par les familles (source user) ne sont jamais touchés.
 */
async function retirerPrixDeLEquipe() {
  const { count } = await prisma.price.deleteMany({
    where: { city: ville, storeId: null, source: { in: ["team", "estimate"] } },
  });
  return count;
}

type Catalogue = Map<string, { id: string; unites: UnitesParLabel }>;

/** Recette retrouvée par son titre ; ses ingrédients sont remplacés à chaque passage. */
async function enregistrerRecette(recette: RecetteDepart, catalogue: Catalogue) {
  const { ingredients, reference, ...champs } = recette;
  const lignes = ingredients.map((ligne) => {
    const ingredient = catalogue.get(ligne.name)!;
    return {
      ingredientId: ingredient.id,
      unitId: ingredient.unites.get(ligne.unit)!,
      quantity: ligne.quantity,
      optional: ligne.optional ?? false,
    };
  });
  const data = { ...champs, source: "team" as const };

  const existante = await prisma.recipe.findFirst({
    where: { title: recette.title, source: "team" },
  });

  await prisma.$transaction(async (tx) => {
    if (existante) {
      await tx.recipe.update({ where: { id: existante.id }, data });
      await tx.recipeIngredient.deleteMany({ where: { recipeId: existante.id } });
      await tx.recipeIngredient.createMany({
        data: lignes.map((ligne) => ({ ...ligne, recipeId: existante.id })),
      });
    } else {
      await tx.recipe.create({ data: { ...data, ingredients: { create: lignes } } });
    }
  });
  // La référence reste dans donnees-depart.ts : le schéma n'a pas de champ pour elle.
  void reference;
}

async function enregistrerPointsDelivery(catalogue: Catalogue) {
  const points = [
    {
      name: "Umami Cocody",
      address: "Rue des Jardins, Cocody",
      commune: "Cocody",
      latitude: 5.3364,
      longitude: -3.9889,
      phone: "+225 07 00 00 01",
      deliveryFeeFcfa: 1500,
      produits: [
        { ingredient: "Riz", unite: "kg", quantity: 100, priceFcfa: 600 },
        { ingredient: "Tomate", unite: "tas", quantity: 50, priceFcfa: 500 },
        { ingredient: "Oignon", unite: "tas", quantity: 40, priceFcfa: 400 },
        { ingredient: "Poulet", unite: "poulet entier", quantity: 20, priceFcfa: 3500 },
        { ingredient: "Huile végétale", unite: "bouteille de 1 l", quantity: 30, priceFcfa: 1200 },
        { ingredient: "Banane plantain", unite: "doigt", quantity: 80, priceFcfa: 150 },
        { ingredient: "Attiéké", unite: "boule", quantity: 60, priceFcfa: 100 },
        { ingredient: "Œufs", unite: "plateau de 30", quantity: 10, priceFcfa: 2500 },
      ],
    },
    {
      name: "Umami Plateau",
      address: "Avenue Chardy, Plateau",
      commune: "Plateau",
      latitude: 5.3199,
      longitude: -4.0166,
      phone: "+225 07 00 00 02",
      deliveryFeeFcfa: 1000,
      produits: [
        { ingredient: "Attiéké", unite: "boule", quantity: 80, priceFcfa: 100 },
        { ingredient: "Poisson fumé", unite: "morceau", quantity: 40, priceFcfa: 500 },
        { ingredient: "Gombo", unite: "tas", quantity: 30, priceFcfa: 250 },
        { ingredient: "Piment frais", unite: "tas", quantity: 25, priceFcfa: 100 },
        { ingredient: "Aubergine", unite: "tas", quantity: 20, priceFcfa: 300 },
        { ingredient: "Tomate", unite: "tas", quantity: 35, priceFcfa: 500 },
        { ingredient: "Oignon", unite: "tas", quantity: 30, priceFcfa: 400 },
      ],
    },
    {
      name: "Umami Yopougon",
      address: "Carrefour Siporex, Yopougon",
      commune: "Yopougon",
      latitude: 5.3393,
      longitude: -4.0827,
      phone: "+225 07 00 00 03",
      deliveryFeeFcfa: 500,
      produits: [
        { ingredient: "Riz", unite: "kg", quantity: 150, priceFcfa: 600 },
        { ingredient: "Huile de palme", unite: "bouteille de 1 l", quantity: 25, priceFcfa: 1300 },
        { ingredient: "Pâte d'arachide", unite: "boule", quantity: 30, priceFcfa: 250 },
        { ingredient: "Gingembre", unite: "morceau", quantity: 50, priceFcfa: 100 },
        { ingredient: "Concentré de tomate", unite: "boîte de 70 g", quantity: 60, priceFcfa: 100 },
        { ingredient: "Œufs", unite: "pièce", quantity: 200, priceFcfa: 90 },
        { ingredient: "Carotte", unite: "tas", quantity: 25, priceFcfa: 500 },
        { ingredient: "Banane plantain", unite: "doigt", quantity: 100, priceFcfa: 150 },
      ],
    },
    {
      name: "Umami Marcory",
      address: "Zone 4C, Marcory",
      commune: "Marcory",
      latitude: 5.3031,
      longitude: -3.9897,
      phone: "+225 07 00 00 04",
      deliveryFeeFcfa: 800,
      produits: [
        { ingredient: "Crevettes", unite: "tas", quantity: 20, priceFcfa: 1500 },
        { ingredient: "Thon frais", unite: "tranche", quantity: 25, priceFcfa: 600 },
        { ingredient: "Citron", unite: "tas", quantity: 15, priceFcfa: 200 },
        { ingredient: "Ail", unite: "tête", quantity: 40, priceFcfa: 150 },
        { ingredient: "Persil", unite: "botte", quantity: 20, priceFcfa: 200 },
        { ingredient: "Pomme de terre", unite: "tas", quantity: 30, priceFcfa: 800 },
        { ingredient: "Carpe", unite: "pièce", quantity: 15, priceFcfa: 1500 },
      ],
    },
  ];

  let nbPoints = 0;
  let nbProduits = 0;

  for (const pt of points) {
    const donnees = {
      name: pt.name,
      address: pt.address,
      commune: pt.commune,
      latitude: pt.latitude,
      longitude: pt.longitude,
      phone: pt.phone,
      deliveryFeeFcfa: pt.deliveryFeeFcfa,
    };
    const existant = await prisma.deliveryPoint.findFirst({ where: { name: pt.name } });
    const point = existant
      ? await prisma.deliveryPoint.update({ where: { id: existant.id }, data: donnees })
      : await prisma.deliveryPoint.create({ data: donnees });
    nbPoints++;

    for (const prod of pt.produits) {
      const entry = catalogue.get(prod.ingredient);
      if (!entry) continue;
      const unitId = entry.unites.get(prod.unite);
      if (!unitId) continue;

      await prisma.deliveryStock.upsert({
        where: {
          deliveryPointId_ingredientId_unitId: {
            deliveryPointId: point.id,
            ingredientId: entry.id,
            unitId,
          },
        },
        update: { quantity: prod.quantity, priceFcfa: prod.priceFcfa },
        create: {
          deliveryPointId: point.id,
          ingredientId: entry.id,
          unitId,
          quantity: prod.quantity,
          priceFcfa: prod.priceFcfa,
        },
      });
      nbProduits++;
    }
  }

  console.log(`Delivery : ${nbPoints} points de stock, ${nbProduits} produits.`);
}

async function main() {
  const retires = await retirerPrixDeLEquipe();
  const generiques: UnitesParLabel = new Map();
  for (const unite of unitesGeneriques) {
    const enregistree = await enregistrerUnite(null, unite.label, unite.grams);
    generiques.set(unite.label, enregistree.id);
  }

  const catalogue: Catalogue = new Map();
  // Ingrédients de départ, puis ceux qui manquaient aux recettes ajoutées par l'équipe
  const ingredients = [...ingredientsDepart, ...ingredientsIa];
  for (const ingredient of ingredients) {
    catalogue.set(ingredient.name, await enregistrerIngredient(ingredient, generiques));
  }

  // Une recette ajoutée dont le titre existe déjà ne remplace jamais celle de départ
  const recettes = [...recettesDepart, ...recettesIa(recettesDepart.map((r) => r.title))];
  for (const recette of recettes) {
    await enregistrerRecette(recette, catalogue);
  }

  // Une base déjà remplie garde le doublon (d'anciens menus peuvent le citer), mais ne le propose plus
  await prisma.recipe.updateMany({
    where: { source: "team", title: { in: Object.keys(DOUBLONS) } },
    data: { validated: false },
  });

  const validees = recettes.filter((recette) => recette.validated).length;
  console.log(
    `Catalogue prêt : ${unitesGeneriques.length} unités génériques, ` +
      `${ingredients.length} ingrédients, ${recettes.length} recettes ` +
      `(${validees} validées).`,
  );
  const nbReleves = Object.values(relevesDepart).flat().length;
  console.log(
    `Prix : ${retires} anciens prix de l'équipe remplacés, ${nbReleves} relevés réels ` +
      `pour ${Object.keys(relevesDepart).length} ingrédients, le reste en estimations.`,
  );

  await enregistrerPointsDelivery(catalogue);

  const quartiers = await enregistrerQuartiersEtMagasins(prisma);
  console.log("Comptes de départ :");
  const maintenant = new Date();
  for (const compte of [compteAdmin, ...comptesTest, compteAminata]) {
    afficherResultat(compte.email, await enregistrerCompte(prisma, compte, quartiers, maintenant));
  }
}

main()
  .catch((erreur: unknown) => {
    console.error("Le remplissage de la base a échoué.", erreur);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
