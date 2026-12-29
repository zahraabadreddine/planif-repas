import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  deliveryOrder: {
    findUnique: vi.fn(),
    updateMany: vi.fn(),
    count: vi.fn(),
  },
  driver: {
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
    delete: vi.fn(),
  },
  user: { update: vi.fn() },
  $transaction: vi.fn(),
}));

vi.mock("@/lib/db", () => ({ prisma: m }));
vi.mock("@/lib/auth/garde", () => ({ exigerAdmin: vi.fn().mockResolvedValue({}) }));

import { POST as assigner } from "@/app/api/admin/delivery-orders/[id]/assign/route";
import { DELETE as supprimer } from "@/app/api/admin/drivers/[id]/route";
import { assignerChauffeurAutomatique } from "@/lib/assignation-chauffeur";

const ID_COMMANDE = "11111111-1111-4111-8111-111111111111";
const ANCIEN = "22222222-2222-4222-8222-222222222222";
const NOUVEAU = "33333333-3333-4333-8333-333333333333";

function requete(corps: unknown) {
  return new Request("http://test/api", { method: "POST", body: JSON.stringify(corps) });
}

beforeEach(() => {
  vi.clearAllMocks();
  m.$transaction.mockImplementation(async (arg: unknown) =>
    typeof arg === "function" ? (arg as (tx: typeof m) => unknown)(m) : Promise.all(arg as unknown[]),
  );
});

describe("assignation par l'admin", () => {
  function preparer(statut = "confirmed", driverId: string | null = ANCIEN) {
    m.deliveryOrder.findUnique.mockResolvedValue({ id: ID_COMMANDE, status: statut, driverId });
    m.driver.findUnique.mockResolvedValue({ id: NOUVEAU });
    m.deliveryOrder.updateMany.mockResolvedValue({ count: 1 });
    m.deliveryOrder.count.mockResolvedValue(0);
    m.driver.update.mockResolvedValue({});
    m.driver.updateMany.mockResolvedValue({ count: 1 });
  }
  const params = { params: Promise.resolve({ id: ID_COMMANDE }) };

  it("libère l'ancien chauffeur quand il n'a plus de course", async () => {
    preparer();
    const reponse = await assigner(requete({ driverId: NOUVEAU }), params);
    expect(reponse.status).toBe(200);
    expect(m.driver.update).toHaveBeenCalledWith({ where: { id: NOUVEAU }, data: { status: "busy" } });
    expect(m.driver.updateMany).toHaveBeenCalledWith({
      where: { id: ANCIEN, status: "busy" },
      data: { status: "available" },
    });
  });

  it("garde l'ancien chauffeur occupé s'il a d'autres courses", async () => {
    preparer();
    m.deliveryOrder.count.mockResolvedValue(1);
    await assigner(requete({ driverId: NOUVEAU }), params);
    expect(m.driver.updateMany).not.toHaveBeenCalled();
  });

  it("refuse une commande annulée entre-temps", async () => {
    preparer();
    m.deliveryOrder.updateMany.mockResolvedValue({ count: 0 });
    const reponse = await assigner(requete({ driverId: NOUVEAU }), params);
    expect(reponse.status).toBe(400);
    expect(m.driver.update).not.toHaveBeenCalled();
  });

  it("refuse une commande déjà livrée", async () => {
    preparer("delivered");
    const reponse = await assigner(requete({ driverId: NOUVEAU }), params);
    expect(reponse.status).toBe(400);
    expect(m.$transaction).not.toHaveBeenCalled();
  });
});

describe("suppression d'un chauffeur", () => {
  const params = { params: Promise.resolve({ id: ANCIEN }) };
  const appel = () => supprimer(new Request("http://test/api", { method: "DELETE" }), params);

  it("refuse s'il a une livraison en cours", async () => {
    m.driver.findUnique.mockResolvedValue({ id: ANCIEN, userId: "u1" });
    m.deliveryOrder.count.mockResolvedValue(1);
    const reponse = await appel();
    expect(reponse.status).toBe(400);
    expect(m.driver.delete).not.toHaveBeenCalled();
    expect(m.user.update).not.toHaveBeenCalled();
  });

  it("supprime et rend le rôle utilisateur sinon", async () => {
    m.driver.findUnique.mockResolvedValue({ id: ANCIEN, userId: "u1" });
    m.deliveryOrder.count.mockResolvedValue(0);
    const reponse = await appel();
    expect(reponse.status).toBe(200);
    expect(m.driver.delete).toHaveBeenCalledWith({ where: { id: ANCIEN } });
    expect(m.user.update).toHaveBeenCalledWith({ where: { id: "u1" }, data: { role: "user" } });
  });
});

describe("assignation automatique", () => {
  function preparer() {
    m.deliveryOrder.findUnique.mockResolvedValue({
      id: ID_COMMANDE,
      status: "pending",
      driverId: null,
      deliveryPoint: { commune: "Yopougon" },
    });
    m.driver.findFirst.mockResolvedValue({ id: NOUVEAU });
    m.driver.updateMany.mockResolvedValue({ count: 1 });
  }

  it("assigne un chauffeur disponible", async () => {
    preparer();
    m.deliveryOrder.updateMany.mockResolvedValue({ count: 1 });
    const chauffeur = await assignerChauffeurAutomatique(ID_COMMANDE);
    expect(chauffeur).toEqual({ id: NOUVEAU });
  });

  it("libère le chauffeur si la commande a été annulée entre-temps", async () => {
    preparer();
    m.deliveryOrder.updateMany.mockResolvedValue({ count: 0 });
    const chauffeur = await assignerChauffeurAutomatique(ID_COMMANDE);
    expect(chauffeur).toBeNull();
    expect(m.driver.updateMany).toHaveBeenLastCalledWith({
      where: { id: NOUVEAU, status: "busy" },
      data: { status: "available" },
    });
  });
});
