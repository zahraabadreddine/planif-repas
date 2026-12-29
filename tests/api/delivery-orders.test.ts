import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  deliveryPoint: { findUnique: vi.fn() },
  deliveryStock: { findUnique: vi.fn(), updateMany: vi.fn() },
  deliveryOrder: { create: vi.fn(), findUniqueOrThrow: vi.fn() },
  marketUnit: { findMany: vi.fn() },
  $transaction: vi.fn(),
  assigner: vi.fn(),
  crediter: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  prisma: {
    deliveryPoint: mocks.deliveryPoint,
    deliveryOrder: mocks.deliveryOrder,
    $transaction: mocks.$transaction,
  },
}));
vi.mock("@/lib/auth/garde", () => {
  const session = {
    userId: "u1",
    role: "parent",
    householdId: "h1",
    acces: { canWrite: true },
  };
  return {
    exigerSession: vi.fn(async () => session),
    exigerEcriture: vi.fn(async () => session),
  };
});
vi.mock("@/lib/assignation-chauffeur", () => ({
  assignerChauffeurAutomatique: mocks.assigner,
}));
vi.mock("@/lib/delivery/crediter-stock", () => ({
  crediterStockLivraison: mocks.crediter,
}));

import { POST } from "@/app/api/delivery/orders/route";

const txClient = {
  deliveryStock: mocks.deliveryStock,
  deliveryOrder: mocks.deliveryOrder,
  marketUnit: mocks.marketUnit,
};

function requete(corps: unknown) {
  return new Request("http://localhost/api/delivery/orders", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(corps),
  });
}

const base = {
  deliveryPointId: "11111111-1111-4111-8111-111111111111",
  items: [
    {
      ingredientId: "22222222-2222-4222-8222-222222222222",
      unitId: "33333333-3333-4333-8333-333333333333",
      quantity: 2,
    },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(txClient));
  mocks.deliveryPoint.findUnique.mockResolvedValue({
    id: "p1",
    deliveryFeeFcfa: 500,
  });
  mocks.deliveryStock.findUnique.mockResolvedValue({
    quantity: 10,
    priceFcfa: 300,
  });
  mocks.deliveryStock.updateMany.mockResolvedValue({ count: 1 });
  mocks.deliveryOrder.create.mockResolvedValue({ id: "c1" });
  mocks.deliveryOrder.findUniqueOrThrow.mockResolvedValue({
    id: "c1",
    totalFcfa: 1100,
    status: "pending",
    paymentMethod: "cash",
  });
  mocks.marketUnit.findMany.mockResolvedValue([
    { id: "33333333-3333-4333-8333-333333333333", gramsEquivalent: 100 },
  ]);
  mocks.assigner.mockResolvedValue(undefined);
  mocks.crediter.mockResolvedValue(undefined);
});

describe("POST /api/delivery/orders", () => {
  it("refuse une livraison sans adresse", async () => {
    const res = await POST(requete({ ...base, type: "delivery" }));
    expect(res.status).toBe(400);
    expect(mocks.deliveryOrder.create).not.toHaveBeenCalled();
  });

  it("refuse une adresse trop courte", async () => {
    const res = await POST(requete({ ...base, type: "delivery", address: "  ab " }));
    expect(res.status).toBe(400);
  });

  it("enregistre l'adresse et assigne un chauffeur pour une livraison", async () => {
    const res = await POST(
      requete({ ...base, type: "delivery", address: "Yopougon, rue du marché" }),
    );
    expect(res.status).toBe(201);
    const donnees = mocks.deliveryOrder.create.mock.calls[0][0].data;
    expect(donnees.address).toBe("Yopougon, rue du marché");
    expect(donnees.status).toBe("pending");
    expect(donnees.totalFcfa).toBe(600 + 500);
    expect(mocks.assigner).toHaveBeenCalledWith("c1");
    expect(mocks.crediter).not.toHaveBeenCalled();
  });

  it("accepte un retrait sans adresse, crédite le stock et n'assigne personne", async () => {
    const res = await POST(requete({ ...base, type: "pickup" }));
    expect(res.status).toBe(201);
    const donnees = mocks.deliveryOrder.create.mock.calls[0][0].data;
    expect(donnees.address).toBeNull();
    expect(donnees.status).toBe("delivered");
    expect(donnees.deliveryFeeFcfa).toBe(0);
    expect(mocks.crediter).toHaveBeenCalledTimes(1);
    const [, foyer, commandeId, items] = mocks.crediter.mock.calls[0];
    expect(foyer).toBe("h1");
    expect(commandeId).toBe("c1");
    expect(items).toEqual([
      {
        ingredientId: "22222222-2222-4222-8222-222222222222",
        unitId: "33333333-3333-4333-8333-333333333333",
        quantity: 2,
        unit: { gramsEquivalent: 100 },
      },
    ]);
    expect(mocks.assigner).not.toHaveBeenCalled();
  });

  it("refuse si le stock du dépôt est insuffisant", async () => {
    mocks.deliveryStock.findUnique.mockResolvedValue({
      quantity: 1,
      priceFcfa: 300,
    });
    const res = await POST(requete({ ...base, type: "pickup" }));
    expect(res.status).toBe(400);
    expect(mocks.deliveryOrder.create).not.toHaveBeenCalled();
  });

  it("refuse si une autre commande a pris le stock entre-temps", async () => {
    mocks.deliveryStock.updateMany.mockResolvedValue({ count: 0 });
    const res = await POST(requete({ ...base, type: "pickup" }));
    expect(res.status).toBe(400);
    expect(mocks.deliveryOrder.create).not.toHaveBeenCalled();
    expect(mocks.crediter).not.toHaveBeenCalled();
  });

  it("garde la commande si l'assignation automatique échoue", async () => {
    mocks.assigner.mockRejectedValue(new Error("panne"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await POST(requete({ ...base, type: "delivery", address: "Cocody, Riviera 2" }));
    expect(res.status).toBe(201);
    spy.mockRestore();
  });
});
