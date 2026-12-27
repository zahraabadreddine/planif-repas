import { z } from "zod";
import { normaliser } from "./membre";

// Petit déjeuner du foyer : la famille dit si elle en prend un, et plutôt sucré ou salé.

export const CHOIXPETITDEJEUNER = ["sucré", "salé", "les deux", "non"] as const;
export type ChoixPetitDejeuner = (typeof CHOIXPETITDEJEUNER)[number];

// strictObject : le foyer vient de la session, jamais de la requête.
export const petitDejeunerSchema = z.strictObject({
  choix: z.enum(CHOIXPETITDEJEUNER, { error: "Choisis sucré, salé, les deux ou non." }),
});

/** Le choix enregistré, ou null s'il est illisible (la question est alors reposée). */
export function lireChoix(valeur: string | null | undefined): ChoixPetitDejeuner | null {
  if (!valeur) return null;
  const cherche = normaliser(valeur);
  return CHOIXPETITDEJEUNER.find((choix) => normaliser(choix) === cherche) ?? null;
}
