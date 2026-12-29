import type { Prisma } from "@prisma/client";
import { calculerExpiration, joursAvant, type ConservationJours } from "@/lib/stock/achats";
import { lieuDeRangement } from "@/lib/stock/achat-liste";

type ItemAvecDetails = {
  ingredientId: string;
  unitId: string;
  quantity: number;
  unit: { gramsEquivalent: number };
};

/**
 * Les produits livrés entrent dans le stock du foyer comme n'importe quel achat :
 * rangés là où ils se gardent le mieux, avec une date de péremption (règle 5 : par mouvement).
 */
export async function crediterStockLivraison(
  tx: Prisma.TransactionClient,
  householdId: string,
  commandeId: string,
  items: ItemAvecDetails[],
): Promise<void> {
  const ingredientIds = [...new Set(items.map((i) => i.ingredientId))];
  const ingredients = await tx.ingredient.findMany({
    where: { id: { in: ingredientIds } },
    select: { id: true, shelfLifeDays: true },
  });
  const conservations = new Map(
    ingredients.map((i) => [i.id, (i.shelfLifeDays ?? {}) as ConservationJours]),
  );
  const maintenant = new Date();
  const reference = `delivery:${commandeId}`;

  for (const item of items) {
    const grams = item.unit.gramsEquivalent * item.quantity;
    const conservation = conservations.get(item.ingredientId) ?? {};
    const location = lieuDeRangement(conservation);
    const expiresAt = calculerExpiration(conservation, location, maintenant);

    const existant = await tx.stockItem.findFirst({
      where: {
        householdId,
        ingredientId: item.ingredientId,
        unitId: item.unitId,
        location,
        status: { in: ["ok", "useSoon"] },
      },
    });

    let stockItemId: string;
    if (existant) {
      // On garde la péremption la plus proche, comme pour un achat déclaré
      const expiration =
        expiresAt && existant.expiresAt && existant.expiresAt < expiresAt
          ? existant.expiresAt
          : (expiresAt ?? existant.expiresAt);
      await tx.stockItem.update({
        where: { id: existant.id },
        data: {
          quantity: { increment: item.quantity },
          expiresAt: expiration,
          status: expiration && joursAvant(expiration) <= 2 ? "useSoon" : "ok",
        },
      });
      stockItemId = existant.id;
    } else {
      const nouveau = await tx.stockItem.create({
        data: {
          householdId,
          ingredientId: item.ingredientId,
          unitId: item.unitId,
          quantity: item.quantity,
          location,
          expiresAt,
          status: expiresAt && joursAvant(expiresAt) <= 2 ? "useSoon" : "ok",
        },
      });
      stockItemId = nouveau.id;
    }

    await tx.stockMovement.create({
      data: { stockItemId, type: "purchase", quantity: item.quantity, grams, reference },
    });

    await tx.shoppingListItem.updateMany({
      where: {
        ingredientId: item.ingredientId,
        checked: false,
        list: { householdId },
      },
      data: { checked: true },
    });
  }
}
