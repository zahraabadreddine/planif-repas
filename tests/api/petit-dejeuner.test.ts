import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ErreurApi } from "@/lib/erreurs";

const m = vi.hoisted(() => {
  const prisma = {
    household: { findUnique: vi.fn() },
    stockItem: { findMany: vi.fn() },
    plannedMeal: { findFirst: vi.fn(), findMany: vi.fn(), update: vi.fn() },
    dishRating: { findMany: vi.fn() },
    mealPlan: { findFirst: vi.fn(), update: vi.fn() },
    learnedPreference: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
    $transaction: (operations: unknown[]) => Promise.all(operations),
  };
  return { prisma, exigerEcriture: vi.fn(), chargerRecettes: vi.fn(), listerMembres: vi.fn() };
});
vi.mock("@/lib/db", () => ({ prisma: m.prisma }));
vi.mock("@/lib/auth/garde", () => ({ exigerEcriture: m.exigerEcriture }));
vi.mock("@/lib/catalogue/recettes", () => ({
  chargerRecettes: m.chargerRecettes,
  lignesPourCout: () => [],
}));
vi.mock("@/lib/catalogue/cout", () => ({ coutRecette: () => ({ parPersonneFcfa: 100 }) }));
vi.mock("@/lib/foyer/membres", () => ({ listerMembres: m.listerMembres }));
vi.mock("@/lib/courses/generation", () => ({ genererListe: vi.fn() }));

import { PUT } from "@/app/api/household/breakfast/route";
import { PATCH } from "@/app/api/planned-meals/[id]/route";

const requete = (corps: unknown, method = "PUT") =>
  new Request("http://localhost/api", {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(corps),
  });

beforeEach(() => {
  vi.clearAllMocks();
  m.exigerEcriture.mockResolvedValue({ userId: "u1", role: "user", householdId: "f1" });
});

describe("PUT /api/household/breakfast", () => {
  it("enregistre le choix pour le foyer de la session", async () => {
    m.prisma.learnedPreference.findFirst.mockResolvedValue(null);
    expect((await PUT(requete({ choix: "salé" }))).status).toBe(200);
    expect(m.prisma.learnedPreference.create.mock.calls[0][0].data).toMatchObject({
      householdId: "f1",
      key: "petit-dejeuner",
      value: "salé",
      source: "user",
    });
  });

  it("met à jour le choix existant, sans doublon", async () => {
    m.prisma.learnedPreference.findFirst.mockResolvedValue({ id: "p1" });
    await PUT(requete({ choix: "non" }));
    expect(m.prisma.learnedPreference.update.mock.calls[0][0].where).toEqual({ id: "p1" });
    expect(m.prisma.learnedPreference.create).not.toHaveBeenCalled();
  });

  it("refuse un choix inconnu, un foyer dans le corps et la lecture seule", async () => {
    expect((await PUT(requete({ choix: "brunch" }))).status).toBe(400);
    expect((await PUT(requete({ choix: "salé", householdId: "f2" }))).status).toBe(400);
    m.exigerEcriture.mockRejectedValue(new ErreurApi("LECTURESEULE"));
    expect((await PUT(requete({ choix: "salé" }))).status).toBe(403);
  });
});

describe("changer un petit déjeuner", () => {
  const ID = "20000000-0000-4000-8000-000000000001";
  const NOUVELLE = "10000000-0000-4000-8000-000000000002";
  const jour = (n: number) => new Date(Date.UTC(2026, 9, 26 + n));
  const recette = (champs: Record<string, unknown> = {}) => ({
    id: NOUVELLE,
    title: "Foul",
    cuisine: "libanaise",
    mealTypes: ["breakfast"],
    tags: ["salé"],
    prepMinutes: 10,
    cookMinutes: 15,
    servings: 4,
    ingredients: [],
    ...champs,
  });
  const repas = (lendemain = "autre") => {
    const base = {
      id: ID,
      recipeId: "ancienne",
      date: jour(1),
      slot: "breakfast",
      servings: 4,
      status: "planned",
      course: null,
      leftoverFromId: null,
    };
    const meals = [base, { ...base, id: "m2", date: jour(2), recipeId: lendemain }];
    const plan = { id: "p", weekStart: jour(0), status: "draft", estimatedCostFcfa: 20000, meals };
    return { ...base, mealPlan: plan };
  };
  const changer = () =>
    PATCH(requete({ recipeId: NOUVELLE }, "PATCH"), { params: Promise.resolve({ id: ID }) });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-26T10:00:00Z"));
    m.listerMembres.mockResolvedValue([
      { id: "a", label: "Awa", allergies: ["arachide"], autresAllergies: [], regimes: [] },
    ]);
    m.prisma.household.findUnique.mockResolvedValue({
      weeklyBudgetFcfa: 25000,
      equipment: ["gaz"],
      cuisinesPreferred: [],
    });
    m.prisma.stockItem.findMany.mockResolvedValue([]);
    m.prisma.plannedMeal.findMany.mockResolvedValue([]);
    m.prisma.dishRating.findMany.mockResolvedValue([]);
    m.prisma.plannedMeal.findFirst.mockResolvedValue(repas());
    m.chargerRecettes.mockResolvedValue([recette()]);
    m.prisma.mealPlan.findFirst.mockResolvedValue({
      id: "p",
      weekStart: jour(0),
      status: "draft",
      estimatedCostFcfa: 20000,
      generationNotes: null,
      meals: [],
    });
  });
  afterEach(() => vi.useRealTimers());

  it("change sa recette et garde le coût à jour", async () => {
    expect((await changer()).status).toBe(200);
    expect(m.prisma.plannedMeal.update).toHaveBeenCalledWith({
      where: { id: ID },
      data: { recipeId: NOUVELLE },
    });
    expect(m.prisma.mealPlan.update.mock.calls[0][0].data).toEqual({ estimatedCostFcfa: 20000 });
  });

  it.each([
    ["un plat du soir", recette({ mealTypes: ["dinner"] }), "autre"],
    ["plus de 30 minutes en semaine", recette({ cookMinutes: 60 }), "autre"],
    ["la recette du lendemain", recette(), NOUVELLE],
    [
      "un allergène",
      recette({
        ingredients: [
          {
            quantity: 1,
            optional: false,
            unit: { gramsEquivalent: 1 },
            ingredient: {
              id: "i",
              name: "Arachide",
              category: "oléagineux",
              allergens: ["arachide"],
              seasonalMonths: [],
            },
          },
        ],
      }),
      "autre",
    ],
  ])("refuse %s", async (_cas, plat, lendemain) => {
    m.chargerRecettes.mockResolvedValue([plat]);
    m.prisma.plannedMeal.findFirst.mockResolvedValue(repas(lendemain));
    expect((await changer()).status).toBe(400);
    expect(m.prisma.plannedMeal.update).not.toHaveBeenCalled();
  });
});
