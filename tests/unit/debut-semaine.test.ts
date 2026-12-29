import { describe, expect, it } from "vitest";
import { composerMenu, type Candidat } from "@/lib/planificateur/composition";
import { debutDeSemaine } from "@/lib/planificateur/debut";
import { composerPetitsDejeuners } from "@/lib/planificateur/petit-dejeuner";
import { creneauxDepuis, verifierMenu } from "@/lib/planificateur/verification";

// Semaine du lundi 28 décembre 2026
const LUNDI = new Date("2026-12-28T00:00:00Z");
const candidats: Candidat[] = Array.from({ length: 14 }, (_, i) => ({
  id: `r${i}`,
  mealTypes: ["lunch", "dinner"],
  minutes: 30,
  coutParPortionFcfa: 100,
  principal: null,
}));
const parametres = { personnes: 4, weekStart: LUNDI, budgetFcfa: 100_000 };

describe("menu préparé en cours de semaine", () => {
  it("commence au prochain repas de la semaine en cours", () => {
    expect(debutDeSemaine(LUNDI, new Date("2026-12-29T09:00:00Z"))).toEqual({
      debut: { jour: 1, slot: "lunch" },
      premierMatin: 1,
    });
    expect(debutDeSemaine(LUNDI, new Date("2026-12-29T18:00:00Z"))).toEqual({
      debut: { jour: 1, slot: "dinner" },
      premierMatin: 2,
    });
  });

  it("prépare la semaine prochaine en entier", () => {
    const prochaine = new Date("2027-01-04T00:00:00Z");
    expect(debutDeSemaine(prochaine, new Date("2026-12-29T18:00:00Z"))).toEqual({
      premierMatin: 0,
    });
  });

  it("ne prévoit rien avant, ni restes d'un dîner jamais cuisiné", () => {
    const debut = { jour: 1, slot: "dinner" } as const;
    const resultat = composerMenu(candidats, { ...parametres, debut });
    if (!resultat.ok) throw new Error(resultat.code);
    const [premier] = resultat.menu.repas;
    expect(premier).toMatchObject({ jour: 1, slot: "dinner", resteDe: null });
    expect(resultat.menu.repas).toHaveLength(11);
    const recettes = candidats.map((c) => ({ ...c, ingredients: [] }));
    const verifier = (creneauxAttendus?: ReadonlySet<string>) =>
      verifierMenu(resultat.menu, recettes, [], parametres, { creneauxAttendus });
    expect(verifier(creneauxDepuis(debut))).toEqual([]);
    expect(verifier().map((p) => p.code)).toContain("NOMBREREPAS");
  });

  it("le dimanche soir, il reste un seul repas", () => {
    const resultat = composerMenu(candidats, { ...parametres, debut: { jour: 6, slot: "dinner" } });
    expect(resultat.ok && resultat.menu.repas).toHaveLength(1);
  });

  it("les petits déjeuners commencent aussi au prochain matin", () => {
    const matins = candidats.map((c) => ({
      ...c,
      mealTypes: ["breakfast" as const],
      gout: "sucré" as const,
    }));
    const choisis = composerPetitsDejeuners(matins, {
      personnes: 4,
      weekStart: LUNDI,
      choix: "sucré",
      premierJour: 5,
    });
    expect(choisis?.repas.map((r) => r.jour)).toEqual([5, 6]);
  });
});
