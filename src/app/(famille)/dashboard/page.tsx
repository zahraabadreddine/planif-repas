import { redirect } from "next/navigation";
import { sessionDeLaPage } from "../foyer/commun";
import { DashboardClient } from "./dashboard-client";
import { VILLE } from "@/lib/catalogue/recettes";
import { prisma } from "@/lib/db";
import { estimerAchat } from "@/lib/depenses/calcul";

export default async function DashboardPage() {
  const session = await sessionDeLaPage();
  if (!session.householdId) redirect("/foyer");

  const maintenant = new Date();
  const debutMois = new Date(maintenant.getFullYear(), maintenant.getMonth(), 1);
  const debutMoisPrec = new Date(maintenant.getFullYear(), maintenant.getMonth() - 1, 1);

  const achats = await prisma.stockMovement.findMany({
    where: {
      stockItem: { householdId: session.householdId },
      createdAt: { gte: debutMoisPrec },
      OR: [
        // Un achat déclaré à la main, ou un article coché. Les produits livrés sont déjà
        // comptés avec leur commande Delivery.
        { type: "purchase", reference: null },
        { type: "purchase", reference: { startsWith: "liste:" } },
        // Un article décoché annule son achat
        { type: "correction", reference: { startsWith: "liste:" } },
      ],
    },
    select: {
      createdAt: true,
      grams: true,
      stockItem: {
        select: {
          ingredient: {
            select: { prices: { where: { city: VILLE }, include: { unit: true } } },
          },
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  const commandesDelivery = await prisma.deliveryOrder.findMany({
    where: {
      householdId: session.householdId,
      createdAt: { gte: debutMoisPrec },
    },
    select: {
      createdAt: true,
      totalFcfa: true,
      deliveryFeeFcfa: true,
      type: true,
      status: true,
    },
    orderBy: { createdAt: "desc" },
  });

  const menus = await prisma.mealPlan.findMany({
    where: {
      householdId: session.householdId,
      createdAt: { gte: debutMoisPrec },
    },
    select: {
      estimatedCostFcfa: true,
      createdAt: true,
      status: true,
    },
  });

  const donnees = {
    achats: achats.map((a) =>
      estimerAchat(
        {
          grams: a.grams,
          createdAt: a.createdAt,
          releves: a.stockItem.ingredient.prices.map((prix) => ({
            priceFcfa: prix.priceFcfa,
            grams: prix.unit.gramsEquivalent,
            source: prix.source,
            observedAt: prix.observedAt,
            placeType: prix.placeType,
          })),
        },
        maintenant,
      ),
    ),
    commandes: commandesDelivery.map((c) => ({
      date: c.createdAt.toISOString(),
      total: c.totalFcfa,
      livraison: c.deliveryFeeFcfa,
      type: c.type,
      statut: c.status,
    })),
    budgets: menus.map((m) => ({
      date: m.createdAt.toISOString(),
      budget: m.estimatedCostFcfa,
      statut: m.status,
    })),
    debutMois: debutMois.toISOString(),
  };

  return <DashboardClient donnees={donnees} />;
}
