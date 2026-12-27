import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ErreurApi } from "@/lib/erreurs";

const m = vi.hoisted(() => {
  const prisma = {
    household: { findUnique: vi.fn() },
    stockItem: { findMany: vi.fn() },
    plannedMeal: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    dishRating: { findMany: vi.fn() },
    mealPlan: { findFirst: vi.fn(), update: vi.fn() },
    $transaction: (operations: unknown[]) => Promise.all(operations),
  };
  return {
    prisma,
    exigerEcriture: vi.fn(),
    chargerRecettes: vi.fn(),
    listerMembres: vi.fn(),
    genererListe: vi.fn(),
  };
});
vi.mock("@/lib/db", () => ({ prisma: m.prisma }));
vi.mock("@/lib/auth/garde", () => ({ exigerEcriture: m.exigerEcriture }));
vi.mock("@/lib/catalogue/recettes", () => ({
  chargerRecettes: m.chargerRecettes,
  lignesPourCout: () => [],
}));
// 100 FCFA par personne
vi.mock("@/lib/catalogue/cout", () => ({
  coutRecette: () => ({ totalFcfa: 400, parPersonneFcfa: 100, sansPrix: [] }),
}));
vi.mock("@/lib/foyer/membres", () => ({ listerMembres: m.listerMembres }));
vi.mock("@/lib/courses/generation", () => ({ genererListe: m.genererListe }));

import { DELETE, POST } from "@/app/api/planned-meals/[id]/side/route";
import { PATCH } from "@/app/api/planned-meals/[id]/route";

const REPAS = "20000000-0000-4000-8000-000000000001";
const RESTE = "20000000-0000-4000-8000-000000000002";
const ENTREE = "10000000-0000-4000-8000-000000000001";
const PLAT = "10000000-0000-4000-8000-000000000002";
const LUNDI = new Date("2026-10-26T00:00:00Z");
const MARDI = new Date("2026-10-27T00:00:00Z");

const contexte = { params: Promise.resolve({ id: REPAS }) };
const requete = (recipeId: string, method = "POST") =>
  new Request("http://localhost/api/planned-meals/x/side", {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ recipeId }),
  });

const recette = (champs: Record<string, unknown> = {}) => ({
  id: ENTREE,
  title: "Taboulé",
  cuisine: "libanaise",
  mealTypes: ["lunch", "dinner"],
  tags: ["entrée"],
  prepMinutes: 30,
  cookMinutes: 0,
  servings: 4,
  ingredients: [],
  ...champs,
});

function repas(champs: Record<string, unknown> = {}, plan: Record<string, unknown> = {}) {
  const base = {
    id: REPAS,
    mealPlanId: "p1",
    recipeId: PLAT,
    date: LUNDI,
    slot: "dinner",
    servings: 8,
    status: "planned",
    course: null,
    leftoverFromId: null,
    recipe: { title: "Yassa" },
    ...champs,
  };
  const reste = { ...base, id: RESTE, date: MARDI, slot: "lunch", servings: 4, course: null };
  return {
    ...base,
    mealPlan: {
      id: "p1",
      weekStart: LUNDI,
      status: "active",
      estimatedCostFcfa: 20000,
      meals: [base, { ...reste, leftoverFromId: REPAS }],
      ...plan,
    },
  };
}

const erreurDe = async (reponse: Response) => (await reponse.json()).error;

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-26T10:00:00Z"));
  m.exigerEcriture.mockResolvedValue({ userId: "u1", role: "user", householdId: "f1" });
  m.listerMembres.mockResolvedValue([
    { id: "a", label: "Awa", allergies: ["arachide"], autresAllergies: [], regimes: [] },
  ]);
  m.chargerRecettes.mockResolvedValue([recette()]);
  m.prisma.household.findUnique.mockResolvedValue({
    weeklyBudgetFcfa: 25000,
    equipment: ["gaz"],
    cuisinesPreferred: [],
  });
  m.prisma.stockItem.findMany.mockResolvedValue([]);
  m.prisma.plannedMeal.findMany.mockResolvedValue([]);
  m.prisma.dishRating.findMany.mockResolvedValue([]);
  m.prisma.plannedMeal.findFirst.mockResolvedValue(repas());
  m.prisma.mealPlan.findFirst.mockResolvedValue({
    id: "p1",
    weekStart: LUNDI,
    status: "active",
    estimatedCostFcfa: 20400,
    generationNotes: null,
    meals: [],
  });
  m.genererListe.mockResolvedValue({ id: "l1" });
});
afterEach(() => vi.useRealTimers());

describe("garder une entrée à côté d'un repas", () => {
  it("l'ajoute pour ce repas seulement, compte son coût et refait la liste", async () => {
    const reponse = await POST(requete(ENTREE), contexte);
    expect(reponse.status).toBe(201);
    // Dîner cuisiné en double (8 portions) : l'entrée est pour les 4 personnes du soir
    expect(m.prisma.plannedMeal.create.mock.calls[0][0].data).toMatchObject({
      recipeId: ENTREE,
      slot: "dinner",
      servings: 4,
      course: "à côté",
    });
    expect(m.prisma.mealPlan.update.mock.calls[0][0].data).toEqual({
      estimatedCostFcfa: { increment: 400 },
    });
    expect(m.genererListe).toHaveBeenCalled();
  });

  it("cherche le repas dans le foyer de la session seulement", async () => {
    m.prisma.plannedMeal.findFirst.mockResolvedValue(null);
    expect((await POST(requete(ENTREE), contexte)).status).toBe(404);
    expect(m.prisma.plannedMeal.findFirst.mock.calls[0][0].where).toEqual({
      id: REPAS,
      mealPlan: { householdId: "f1" },
    });
  });

  it("refuse la lecture seule (403)", async () => {
    m.exigerEcriture.mockRejectedValue(new ErreurApi("INTERDIT"));
    expect((await POST(requete(ENTREE), contexte)).status).toBe(403);
  });

  it.each([
    ["un plat complet", recette({ tags: [] }), "plat complet"],
    [
      "un allergène",
      recette({
        ingredients: [
          { ingredient: { name: "Arachide", category: "oléagineux", allergens: ["arachide"] } },
        ],
      }),
      "ne convient pas",
    ],
    ["un plat au four sans four", recette({ tags: ["entrée", "four"] }), "four"],
    ["plus de 60 minutes un soir de semaine", recette({ cookMinutes: 90 }), "60 minutes"],
  ])("refuse %s", async (_cas, plat, texte) => {
    m.chargerRecettes.mockResolvedValue([plat]);
    const reponse = await POST(requete(ENTREE), contexte);
    expect(reponse.status).toBe(400);
    expect((await erreurDe(reponse)).message).toContain(texte);
    expect(m.prisma.plannedMeal.create).not.toHaveBeenCalled();
  });

  it("refuse si la semaine dépasse le budget", async () => {
    m.prisma.plannedMeal.findFirst.mockResolvedValue(repas({}, { estimatedCostFcfa: 24700 }));
    const reponse = await POST(requete(ENTREE), contexte);
    expect((await erreurDe(reponse)).code).toBe("BUDGETDEPASSE");
    expect(m.prisma.plannedMeal.create).not.toHaveBeenCalled();
  });
});

describe("retirer une entrée", () => {
  it("la retire et enlève son coût", async () => {
    m.prisma.plannedMeal.findFirst.mockResolvedValue(
      repas({ course: "à côté", recipeId: ENTREE, servings: 4 }),
    );
    expect((await DELETE(requete(ENTREE), contexte)).status).toBe(200);
    expect(m.prisma.plannedMeal.delete).toHaveBeenCalledWith({ where: { id: REPAS } });
    expect(m.prisma.mealPlan.update.mock.calls[0][0].data).toEqual({ estimatedCostFcfa: 19600 });
  });

  it.each([null, "entrée"])(
    "ne retire jamais un repas ordinaire ou de fête (%s)",
    async (course) => {
      m.prisma.plannedMeal.findFirst.mockResolvedValue(repas({ course }));
      expect((await DELETE(requete(ENTREE), contexte)).status).toBe(400);
      expect(m.prisma.plannedMeal.delete).not.toHaveBeenCalled();
    },
  );
});

describe("remplacer un plat par une entrée", () => {
  it("est refusé, avec le conseil de l'ajouter à côté", async () => {
    const reponse = await PATCH(requete(ENTREE, "PATCH"), contexte);
    expect(reponse.status).toBe(400);
    expect((await erreurDe(reponse)).message).toContain("à côté du plat");
    expect(m.prisma.plannedMeal.update).not.toHaveBeenCalled();
  });
});
