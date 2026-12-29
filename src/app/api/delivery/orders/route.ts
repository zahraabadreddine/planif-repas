import { NextResponse } from "next/server";
import { z } from "zod";
import { exigerEcriture, exigerSession } from "@/lib/auth/garde";
import { gererErreur, ErreurApi } from "@/lib/erreurs";
import { prisma } from "@/lib/db";
import { QUANTITEMAX } from "@/lib/validation/stock";
import { assignerChauffeurAutomatique } from "@/lib/assignation-chauffeur";
import { crediterStockLivraison } from "@/lib/delivery/crediter-stock";

const schemaCommande = z
  .object({
    deliveryPointId: z.uuid({ error: "Choisis un point de vente." }),
    type: z.enum(["delivery", "pickup"]),
    paymentMethod: z.enum(["cash", "wave", "orange_money"]).default("cash"),
    address: z.string().trim().max(200).optional(),
    items: z
      .array(
        z.object({
          ingredientId: z.uuid({ error: "Choisis un produit." }),
          unitId: z.uuid({ error: "Choisis une unité." }),
          // Les points de vente vendent des unités entières (1 kg, 2 tas)
          quantity: z
            .number()
            .int({ error: "La quantité doit être entière." })
            .min(1, { error: "La quantité doit être positive." })
            .max(QUANTITEMAX, { error: `${QUANTITEMAX} au maximum : vérifie la quantité.` }),
        }),
      )
      .min(1),
  })
  .refine((c) => c.type !== "delivery" || (c.address ?? "").length >= 5, {
    message: "Indique l'adresse de livraison.",
    path: ["address"],
  });

type ItemAggrege = { ingredientId: string; unitId: string; quantity: number };

function agregerItems(
  items: { ingredientId: string; unitId: string; quantity: number }[],
): ItemAggrege[] {
  const carte = new Map<string, ItemAggrege>();
  for (const item of items) {
    const cle = `${item.ingredientId}:${item.unitId}`;
    const existant = carte.get(cle);
    if (existant) {
      existant.quantity += item.quantity;
    } else {
      carte.set(cle, { ...item });
    }
  }
  return [...carte.values()];
}

export async function POST(request: Request) {
  try {
    const session = await exigerEcriture();
    if (!session.householdId) throw new ErreurApi("FOYERMANQUANT");

    const body = schemaCommande.parse(await request.json());
    const itemsAgreges = agregerItems(body.items);

    const point = await prisma.deliveryPoint.findUnique({
      where: { id: body.deliveryPointId, status: "active" },
    });
    if (!point) throw new ErreurApi("INTROUVABLE");

    const fraisLivraison = body.type === "delivery" ? point.deliveryFeeFcfa : 0;

    const order = await prisma.$transaction(async (tx) => {
      let totalProduits = 0;
      const itemsAvecPrix: (ItemAggrege & { priceFcfa: number })[] = [];

      for (const item of itemsAgreges) {
        const stock = await tx.deliveryStock.findUnique({
          where: {
            deliveryPointId_ingredientId_unitId: {
              deliveryPointId: body.deliveryPointId,
              ingredientId: item.ingredientId,
              unitId: item.unitId,
            },
          },
        });
        if (!stock || stock.quantity < item.quantity) {
          throw new ErreurApi(
            "DONNEESINVALIDES",
            "Stock insuffisant pour un des produits.",
          );
        }

        const prixLigne = Math.round(stock.priceFcfa * item.quantity);
        totalProduits += prixLigne;
        itemsAvecPrix.push({ ...item, priceFcfa: prixLigne });

        // Décrémentation atomique : si une autre commande a pris le stock entre-temps, rien n'est modifié
        const maj = await tx.deliveryStock.updateMany({
          where: {
            deliveryPointId: body.deliveryPointId,
            ingredientId: item.ingredientId,
            unitId: item.unitId,
            quantity: { gte: item.quantity },
          },
          data: { quantity: { decrement: item.quantity } },
        });
        if (maj.count !== 1) {
          throw new ErreurApi(
            "DONNEESINVALIDES",
            "Stock insuffisant pour un des produits.",
          );
        }
      }

      const totalFcfa = totalProduits + fraisLivraison;

      const commande = await tx.deliveryOrder.create({
        data: {
          household: { connect: { id: session.householdId! } },
          deliveryPoint: { connect: { id: body.deliveryPointId } },
          type: body.type,
          paymentMethod: body.paymentMethod,
          deliveryFeeFcfa: fraisLivraison,
          totalFcfa,
          address: body.type === "delivery" ? body.address : null,
          status: body.type === "pickup" ? "delivered" : "pending",
          items: {
            create: itemsAvecPrix.map((item) => ({
              ingredient: { connect: { id: item.ingredientId } },
              unit: { connect: { id: item.unitId } },
              quantity: item.quantity,
              priceFcfa: item.priceFcfa,
            })),
          },
        },
      });

      // Retrait sur place : les produits sont remis tout de suite, le stock de la famille est crédité
      if (body.type === "pickup") {
        const unites = await tx.marketUnit.findMany({
          where: { id: { in: itemsAgreges.map((i) => i.unitId) } },
          select: { id: true, gramsEquivalent: true },
        });
        const grammes = new Map(unites.map((u) => [u.id, u.gramsEquivalent]));
        await crediterStockLivraison(
          tx,
          session.householdId!,
          commande.id,
          itemsAgreges.map((item) => ({
            ...item,
            unit: { gramsEquivalent: grammes.get(item.unitId) ?? 0 },
          })),
        );
      }

      return commande;
    });

    if (body.type !== "pickup") {
      try {
        await assignerChauffeurAutomatique(order.id);
      } catch (erreur) {
        console.error(
          `Assignation automatique échouée pour la commande ${order.id} :`,
          erreur,
        );
      }
    }

    const commandeFinale = await prisma.deliveryOrder.findUniqueOrThrow({
      where: { id: order.id },
      select: { id: true, totalFcfa: true, status: true, paymentMethod: true },
    });

    return NextResponse.json(commandeFinale, { status: 201 });
  } catch (erreur) {
    return gererErreur(erreur);
  }
}

export async function GET() {
  try {
    const session = await exigerSession();
    if (!session.householdId) throw new ErreurApi("FOYERMANQUANT");

    const orders = await prisma.deliveryOrder.findMany({
      where: { householdId: session.householdId },
      include: {
        deliveryPoint: { select: { name: true, address: true } },
        items: {
          include: {
            ingredient: { select: { name: true } },
            unit: { select: { label: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 20,
    });

    return NextResponse.json(orders);
  } catch (erreur) {
    return gererErreur(erreur);
  }
}
