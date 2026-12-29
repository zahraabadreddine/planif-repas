import { describe, expect, it } from "vitest";
import { classerOptions, type OptionAClasser } from "@/lib/urgence/classement";

const option = (
  recipeId: string,
  minutes: number,
  limites: OptionAClasser["limites"] = [],
): OptionAClasser => ({ recipeId, name: recipeId, minutes, useSoon: false, limites });

const ids = (options: { recipeId: string }[]) => options.map((o) => o.recipeId);

describe("classement du mode urgence", () => {
  it("les plats faisables d'abord, puis ceux à qui il manque le moins", () => {
    const manque = (...noms: string[]) => noms.map((ingredient) => ({ ingredient, personnes: 0 }));
    const options = [
      option("deux-manquants", 5, manque("Ail", "Sel")),
      option("un-manquant", 10, manque("Piment frais")),
      option("complet", 20),
    ];
    const classees = classerOptions(options, 30, 4);
    expect(ids(classees)).toEqual(["complet", "un-manquant", "deux-manquants"]);
    expect(classees[1].manquants).toEqual(["Piment frais"]);
  });

  it("écarte un plat trop long ou auquel il manque trop de choses", () => {
    const vide = ["Riz", "Poulet", "Tomate"].map((ingredient) => ({ ingredient, personnes: 0 }));
    expect(classerOptions([option("long", 45), option("vide", 10, vide)], 30, 4)).toEqual([]);
  });

  it("tient compte du nombre de personnes : assez d'œufs pour 4, pas pour 6", () => {
    const omelette = option("omelette", 10, [{ ingredient: "Œufs", personnes: 4 }]);
    expect(classerOptions([omelette], 20, 4)[0].manquants).toEqual([]);
    expect(classerOptions([omelette], 20, 6)[0].manquants).toEqual(["Œufs"]);
  });

  it("montre 3 options au plus", () => {
    expect(
      classerOptions(
        [1, 2, 3, 4].map((n) => option(`r${n}`, n)),
        30,
        4,
      ),
    ).toHaveLength(3);
  });
});
