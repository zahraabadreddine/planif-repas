import { describe, expect, it } from "vitest";
import { estimerAchat, totauxDepenses } from "@/lib/depenses/calcul";

const MAINTENANT = new Date("2026-12-29T12:00:00Z");
const releves = [
  {
    priceFcfa: 600,
    grams: 1000,
    source: "team" as const,
    observedAt: new Date("2026-12-20T12:00:00Z"),
    placeType: "market" as const,
  },
];
const achat = (grams: number, prix = releves) =>
  estimerAchat({ grams, createdAt: MAINTENANT, releves: prix }, MAINTENANT);

describe("dépenses du foyer", () => {
  it("compte les achats au marché, estimés au meilleur prix", () => {
    expect(achat(2000).montantFcfa).toBe(1200);
    expect(totauxDepenses([achat(2000), achat(500)], [])).toMatchObject({
      nbAchats: 2,
      achatsFcfa: 1500,
      totalFcfa: 1500,
    });
  });

  it("un article décoché annule son achat", () => {
    expect(totauxDepenses([achat(2000), achat(-2000)], [])).toMatchObject({
      nbAchats: 0,
      achatsFcfa: 0,
    });
  });

  it("une commande annulée ne compte ni dans le total ni dans les frais", () => {
    const commandes = [
      { total: 2700, livraison: 1500, statut: "received" },
      { total: 9000, livraison: 1500, statut: "cancelled" },
    ];
    expect(totauxDepenses([achat(1000)], commandes)).toMatchObject({
      deliveryFcfa: 2700,
      fraisLivraisonFcfa: 1500,
      totalFcfa: 3300,
    });
  });

  it("signale un achat sans prix connu au lieu de l'inventer", () => {
    expect(totauxDepenses([achat(1000, [])], [])).toMatchObject({
      nbAchats: 1,
      achatsSansPrix: 1,
      totalFcfa: 0,
    });
  });
});
