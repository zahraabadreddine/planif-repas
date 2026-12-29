import { describe, expect, it } from "vitest";
import type { LigneRecette } from "@/lib/catalogue/recettes";
import type { Candidat } from "@/lib/planificateur/composition";
import { composerDansLeBudget, creerCoutPanier } from "@/lib/planificateur/panier";

const MAINTENANT = new Date("2026-12-29T12:00:00Z");

/** Un ingrédient vendu en sachets de 500 g, à ce prix le sachet. */
const ingredient = (id: string, prixSachet: number) => {
  const sachet = { id: `u-${id}`, label: "sachet", gramsEquivalent: 500 };
  return {
    id,
    units: [sachet],
    defaultUnit: sachet,
    prices: [
      {
        priceFcfa: prixSachet,
        unit: sachet,
        source: "team",
        observedAt: MAINTENANT,
        placeType: "market",
      },
    ],
  };
};

/** Une recette pour 4 qui utilise 100 g de chaque ingrédient. */
const recette = (id: string, ...ingredients: ReturnType<typeof ingredient>[]) =>
  ({
    id,
    servings: 4,
    ingredients: ingredients.map((i) => ({
      quantity: 100,
      optional: false,
      unit: { gramsEquivalent: 1 },
      ingredient: i,
    })),
  }) as unknown as LigneRecette;

const sel = ingredient("sel", 100);
const riz = ingredient("riz", 1000);

describe("coût réel des courses", () => {
  const cout = creerCoutPanier([recette("a", sel, riz), recette("b", riz)], [], MAINTENANT);

  it("compte des sachets entiers, partagés entre les repas", () => {
    expect(cout([{ recetteId: "a", portions: 4 }])).toBe(1100);
    expect(
      cout([
        { recetteId: "a", portions: 4 },
        { recetteId: "b", portions: 4 },
      ]),
    ).toBe(1100);
  });

  it("ne compte ni les restes ni ce qui est déjà en stock", () => {
    expect(
      cout([
        { recetteId: "a", portions: 4 },
        { recetteId: "b", portions: 24, resteDe: 0 },
      ]),
    ).toBe(1100);
    const avecStock = creerCoutPanier(
      [recette("a", sel, riz)],
      [{ ingredientId: "riz", grams: 500 }],
      MAINTENANT,
    );
    expect(avecStock([{ recetteId: "a", portions: 4 }])).toBe(100);
  });
});

describe("menu dans le budget des courses", () => {
  // 14 plats au riz, et des plats mieux classés qui demandent chacun un sachet cher
  const simples = Array.from({ length: 14 }, (_, i) => recette(`simple${i}`, riz));
  const chers = Array.from({ length: 5 }, (_, i) =>
    recette(`cher${i}`, ingredient(`rare${i}`, 5000)),
  );
  const recettes = [...chers, ...simples];
  const candidats: Candidat[] = recettes.map((r) => ({
    id: r.id,
    mealTypes: ["lunch", "dinner"],
    minutes: 30,
    coutParPortionFcfa: 10,
    principal: null,
  }));
  const parametres = {
    personnes: 4,
    weekStart: new Date("2027-01-04T00:00:00Z"),
    budgetFcfa: 9000,
  };
  const cout = creerCoutPanier(recettes, [], MAINTENANT);

  it("remplace les plats qui alourdissent les courses", () => {
    const resultat = composerDansLeBudget(candidats, parametres, {
      budgetCoursesFcfa: 9000,
      coutPanier: cout,
    });
    if (!resultat.ok) throw new Error(resultat.code);
    expect(resultat.coursesFcfa).toBeLessThanOrEqual(9000);
    expect(resultat.coursesFcfa).toBe(cout(resultat.menu.repas));
  });

  it("garde le menu le moins cher quand le budget est impossible à tenir", () => {
    const resultat = composerDansLeBudget(candidats, parametres, {
      budgetCoursesFcfa: 500,
      coutPanier: cout,
    });
    if (!resultat.ok) throw new Error(resultat.code);
    expect(resultat.menu.repas.some((r) => r.recetteId.startsWith("cher"))).toBe(false);
    expect(resultat.coursesFcfa).toBeGreaterThan(500);
  });
});
