import { z } from "zod";
import type { SessionVerifiee } from "@/lib/auth/garde";
import { creerProposition } from "@/lib/agent/proposals";
import { chiffrerACote } from "@/lib/planificateur/a-cote";
import type { ContexteOutil, OutilAgent } from "./types";

const schema = z
  .object({
    repasId: z.uuid().describe("Identifiant du repas du menu (getWeekPlan) à accompagner"),
    recetteId: z
      .uuid()
      .describe("Identifiant de l'entrée, de l'accompagnement ou du dessert (searchRecipes)"),
  })
  .strict();

type Input = z.infer<typeof schema>;

async function executer(session: SessionVerifiee, input: Input, contexte: ContexteOutil) {
  const aCote = await chiffrerACote(session, input.repasId, input.recetteId);
  const proposition = await creerProposition(contexte.conversationId, "mealChange", { aCote });
  return {
    propositionId: proposition.id,
    type: proposition.type,
    statut: proposition.status,
    expireA: proposition.expiresAt,
    ...aCote,
    message: `Je propose « ${aCote.titre} » à côté de « ${aCote.repas} ». La famille confirme si elle veut la garder ; le plat principal ne change pas.`,
  };
}

export const proposerACote: OutilAgent<typeof schema> = {
  nom: "proposerACote",
  description:
    "Propose une entrée, un mezzé, un accompagnement ou un dessert à côté d'un repas déjà au menu, sans remplacer le plat. La famille le garde ou le refuse. Le code vérifie allergies, temps et budget.",
  schema,
  executer,
};
