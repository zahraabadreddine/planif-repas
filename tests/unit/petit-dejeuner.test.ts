import { describe, expect, it } from "vitest";
import {
  composerPetitsDejeuners,
  goutDe,
  type CandidatMatin,
  type Gout,
} from "@/lib/planificateur/petit-dejeuner";
import { creneauxSeul } from "@/lib/planificateur/accompagnement";
import { lireChoix } from "@/lib/validation/petit-dejeuner";
import { recettesDepart } from "../../prisma/donnees-depart";
import { recettesIa } from "../../prisma/recettes-ia";

const recette = (id: string, gout: Gout, minutes = 20, cout = 100): CandidatMatin => ({
  id,
  gout,
  minutes,
  coutParPortionFcfa: cout,
  mealTypes: ["breakfast"],
  principal: null,
});
const OPTIONS = { personnes: 4, weekStart: new Date("2026-12-28T00:00:00Z") };
const ids = (r: ReturnType<typeof composerPetitsDejeuners>) => r!.repas.map((x) => x.recetteId);

describe("petits déjeuners de la semaine", () => {
  const catalogue = [
    recette("bouillie", "sucré"),
    recette("crepes", "sucré", 30, 200),
    recette("omelette", "salé"),
    recette("foul", "salé", 25, 150),
  ];

  it("respecte le goût choisi, sans la même recette deux jours de suite", () => {
    const resultat = composerPetitsDejeuners(catalogue, { ...OPTIONS, choix: "sucré" });
    const servis = ids(resultat);
    expect(servis).toHaveLength(7);
    expect(new Set(servis)).toEqual(new Set(["bouillie", "crepes"]));
    expect(servis.every((id, i) => id !== servis[i - 1])).toBe(true);
    expect(resultat!.autreGout).toBe(false);
  });

  it("alterne sucré et salé pour « les deux »", () => {
    const servis = ids(composerPetitsDejeuners(catalogue, { ...OPTIONS, choix: "les deux" }));
    const gouts = servis.map((id) => catalogue.find((c) => c.id === id)!.gout);
    expect(gouts).toEqual(["sucré", "salé", "sucré", "salé", "sucré", "salé", "sucré"]);
  });

  it("garde les recettes longues pour le week-end", () => {
    const avecLongue = [recette("manakish", "salé", 50), ...catalogue];
    const servis = ids(composerPetitsDejeuners(avecLongue, { ...OPTIONS, choix: "salé" }));
    expect(servis.slice(0, 5)).not.toContain("manakish");
    expect(servis.slice(5)).toContain("manakish");
  });

  it("complète avec l'autre goût s'il manque des recettes, et le signale", () => {
    const resultat = composerPetitsDejeuners(
      [recette("bouillie", "sucré"), recette("omelette", "salé")],
      { ...OPTIONS, choix: "sucré" },
    );
    expect(ids(resultat)).toContain("omelette");
    expect(resultat!.autreGout).toBe(true);
  });

  it("renvoie null sans assez de recettes du matin", () => {
    expect(
      composerPetitsDejeuners([recette("seule", "sucré")], { ...OPTIONS, choix: "sucré" }),
    ).toBeNull();
  });

  it("calcule le coût pour tout le foyer", () => {
    const resultat = composerPetitsDejeuners(catalogue.slice(0, 2), {
      ...OPTIONS,
      choix: "sucré",
      economique: true,
    });
    // 4 matins à 100 et 3 à 200, pour 4 personnes
    expect(resultat!.totalFcfa).toBe(4000);
  });
});

describe("catalogue du matin", () => {
  it("chaque recette du petit déjeuner est sucrée ou salée", () => {
    const toutes = [...recettesDepart, ...recettesIa(recettesDepart.map((r) => r.title))];
    const matin = toutes.filter((r) => creneauxSeul(r).includes("breakfast"));
    expect(matin.length).toBeGreaterThanOrEqual(14);
    expect(matin.filter((r) => goutDe(r.tags) === null).map((r) => r.title)).toEqual([]);
  });
});

describe("réponse de la famille", () => {
  it("se relit sans tenir compte des accents ; illisible, la question est reposée", () => {
    expect(lireChoix("Sucre")).toBe("sucré");
    expect(lireChoix("les deux")).toBe("les deux");
    expect(lireChoix("parfois")).toBeNull();
    expect(lireChoix(null)).toBeNull();
  });
});
