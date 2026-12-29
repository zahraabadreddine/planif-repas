import { describe, expect, it } from "vitest";
import {
  COURSEACOTE,
  creneauxSeul,
  estACote,
  estPlatDeFete,
  roleACote,
} from "@/lib/planificateur/accompagnement";
import { recettesDepart } from "../../prisma/donnees-depart";
import { recettesIa } from "../../prisma/recettes-ia";

// Une entrée, un mezzé, un accompagnement ou un dessert ne fait pas un repas à lui seul.

const catalogue = [...recettesDepart, ...recettesIa(recettesDepart.map((r) => r.title))];
const recette = (titre: string) => catalogue.find((r) => r.title === titre)!;

describe("plats qui ne font pas un repas", () => {
  it.each([
    "Houmous",
    "Taboulé",
    "Baba ghanouj",
    "Zaalouk d'aubergines",
    "Salade méchouia",
    "Pain pita maison",
    "Gratin dauphinois",
    "Namoura à la semoule",
  ])("%s n'est jamais servi seul à midi ou le soir", (titre) => {
    const seul = creneauxSeul(recette(titre));
    expect(seul).not.toContain("lunch");
    expect(seul).not.toContain("dinner");
  });

  it("toutes les recettes étiquetées « salade » sont des entrées", () => {
    const salades = catalogue.filter((r) => r.tags.includes("salade"));
    expect(salades.length).toBeGreaterThan(0);
    expect(salades.map((r) => roleACote(r.tags))).toEqual(salades.map(() => "entrée"));
  });

  it("un dessert du matin reste possible au petit déjeuner", () => {
    expect(creneauxSeul(recette("Riz au lait libanais"))).toEqual(["breakfast"]);
  });

  it("un plat complet garde tous ses créneaux", () => {
    expect(creneauxSeul(recette("Garba"))).toEqual(["lunch", "dinner"]);
    expect(roleACote(recette("Falafels").tags)).toBeNull();
  });

  it("distingue un plat à côté d'un plat de fête", () => {
    expect(estACote({ course: COURSEACOTE })).toBe(true);
    expect(estPlatDeFete({ course: COURSEACOTE })).toBe(false);
    expect(estPlatDeFete({ course: "entrée" })).toBe(true);
    expect(estPlatDeFete({ course: null })).toBe(false);
  });
});
