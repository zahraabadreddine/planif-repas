import { afterEach, describe, expect, it, vi } from "vitest";

// Règle 7 : une erreur technique d'un outil ne part jamais chez le fournisseur d'IA.

const { executer } = vi.hoisted(() => ({ executer: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: {} }));
vi.mock("@/lib/agent/tools", async () => {
  const { z } = await import("zod");
  const outil = { nom: "essai", schema: z.object({ minutes: z.number().optional() }), executer };
  return {
    OUTILS: new Map([["essai", outil]]),
    definitionsOutils: () => [],
    outilsAnthropicSchema: () => [],
  };
});

import { executerOutil } from "@/lib/agent/orchestrateur";
import { ErreurApi } from "@/lib/erreurs";
import type { SessionVerifiee } from "@/lib/auth/garde";

const SESSION: SessionVerifiee = {
  userId: "u1",
  role: "user",
  householdId: "h1",
  acces: "proprietaire",
};
const table = { versLibelle: new Map(), versSurnom: new Map() };
const appeler = (input: unknown = {}) =>
  executerOutil(SESSION, { nom: "essai", input }, table, "c1");

afterEach(() => vi.restoreAllMocks());

describe("erreur d'un outil", () => {
  it("cache le détail d'une erreur de la base", async () => {
    const journal = vi.spyOn(console, "error").mockImplementation(() => {});
    executer.mockRejectedValue(new Error("prisma.user.findUnique() email=aminata@exemple.ci"));
    const { contenu, erreur } = await appeler();
    expect(erreur).toBe(true);
    expect(contenu).not.toMatch(/prisma|aminata/);
    expect(JSON.stringify(journal.mock.calls)).not.toContain("aminata");
  });

  it("garde nos messages en français", async () => {
    executer.mockRejectedValue(new ErreurApi("BUDGETDEPASSE"));
    expect((await appeler()).contenu).toContain("dépasse le budget");
  });

  it("dit à l'IA quel argument corriger", async () => {
    expect((await appeler({ minutes: "vingt" })).contenu).toContain("minutes");
  });
});
