import type { MealSlot } from "@prisma/client";

// Entrées, mezzés, accompagnements et desserts : ils ne font pas un repas à eux seuls.
// Le code ne les choisit jamais seuls à midi ou le soir ; la famille peut en garder un
// à côté d'un plat (PlannedMeal.course = « à côté ») ou dans un menu de fête.

/** Étiquettes de recette qui disent « pas un repas complet ». */
export const ROLESACOTE = ["entrée", "accompagnement", "dessert"] as const;
export type RoleACote = (typeof ROLESACOTE)[number];

/** Valeur de PlannedMeal.course pour un plat gardé à côté d'un repas ordinaire. */
export const COURSEACOTE = "à côté";

/** Rôle d'une recette qui accompagne un plat, ou null si elle fait un repas complet. */
export function roleACote(tags: string[]): RoleACote | null {
  return ROLESACOTE.find((role) => tags.includes(role)) ?? null;
}

/** Repas que la recette peut faire à elle seule : aucun, sauf le matin pour un dessert (crêpes). */
export function creneauxSeul(recette: { tags: string[]; mealTypes: MealSlot[] }): MealSlot[] {
  const role = roleACote(recette.tags);
  if (!role) return recette.mealTypes;
  return role === "dessert" ? recette.mealTypes.filter((creneau) => creneau === "breakfast") : [];
}

type AvecCourse = { course?: string | null };

export const estACote = (repas: AvecCourse) => repas.course === COURSEACOTE;

/** Un des plats d'un repas de fête (et non une entrée gardée à côté d'un repas ordinaire). */
export const estPlatDeFete = (repas: AvecCourse) => Boolean(repas.course) && !estACote(repas);
