import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Prisma } from "@prisma/client";

vi.mock("@/lib/db", () => ({ prisma: {} }));

import { crediterStockLivraison } from "@/lib/delivery/crediter-stock";

const tx = {
  ingredient: { findMany: vi.fn() },
  stockItem: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
  stockMovement: { create: vi.fn() },
  shoppingListItem: { updateMany: vi.fn() },
};

const item = { ingredientId: "ing1", unitId: "u1", quantity: 2, unit: { gramsEquivalent: 500 } };

function appeler() {
  return crediterStockLivraison(tx as unknown as Prisma.TransactionClient, "foyer1", "cmd1", [
    item,
  ]);
}

describe("crediterStockLivraison", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    tx.stockItem.findFirst.mockResolvedValue(null);
    tx.stockItem.create.mockResolvedValue({ id: "s1" });
  });

  it("range au frigo avec une péremption et signale à consommer vite si elle est proche", async () => {
    tx.ingredient.findMany.mockResolvedValue([
      { id: "ing1", shelfLifeDays: { ambiant: 1, frigo: 2 } },
    ]);
    await appeler();
    const data = tx.stockItem.create.mock.calls[0][0].data;
    expect(data.location).toBe("fridge");
    expect(data.expiresAt).toBeInstanceOf(Date);
    expect(data.status).toBe("useSoon");
  });

  it("garde le statut ok quand la conservation est longue, au placard sans frigo", async () => {
    tx.ingredient.findMany.mockResolvedValue([{ id: "ing1", shelfLifeDays: { ambiant: 365 } }]);
    await appeler();
    const data = tx.stockItem.create.mock.calls[0][0].data;
    expect(data.location).toBe("pantry");
    expect(data.status).toBe("ok");
  });

  it("fusionne avec l'article du même lieu et garde la péremption la plus proche", async () => {
    tx.ingredient.findMany.mockResolvedValue([{ id: "ing1", shelfLifeDays: { frigo: 10 } }]);
    const proche = new Date(Date.now() + 86400000);
    tx.stockItem.findFirst.mockResolvedValue({ id: "s9", expiresAt: proche });
    await appeler();
    expect(tx.stockItem.create).not.toHaveBeenCalled();
    const data = tx.stockItem.update.mock.calls[0][0].data;
    expect(data.expiresAt).toBe(proche);
    expect(data.status).toBe("useSoon");
    expect(tx.stockMovement.create.mock.calls[0][0].data).toMatchObject({
      stockItemId: "s9",
      type: "purchase",
      quantity: 2,
      grams: 1000,
      reference: "delivery:cmd1",
    });
  });

  it("coche la liste de courses du foyer", async () => {
    tx.ingredient.findMany.mockResolvedValue([{ id: "ing1", shelfLifeDays: {} }]);
    await appeler();
    expect(tx.shoppingListItem.updateMany.mock.calls[0][0].where).toMatchObject({
      ingredientId: "ing1",
      list: { householdId: "foyer1" },
    });
  });
});
