import type { MealSlot } from "@prisma/client";
import type { SessionVerifiee } from "@/lib/auth/garde";
import { creneauxSeul } from "@/lib/planificateur/accompagnement";
import {
  recettesAvecLimites,
  suggererRecettes,
  type SuggestionRecette,
} from "@/lib/stock/vider-frigo";
import { MANQUANTSMAX, PERSONNESMAX, type OptionAClasser } from "./classement";

// Mode urgence (EF-17) : « pas le temps, qu'est-ce que je peux faire vite ? »
// Filtre les recettes faisables avec le stock par temps total (règle 3 : calcul par le code).

export type OptionUrgence = SuggestionRecette & {
  totalMinutes: number;
};

export async function suggestionsUrgence(
  session: SessionVerifiee,
  maxMinutes: number,
  nbPersonnes?: number,
  // Le repas du moment : on ne propose pas une sauce graine au petit déjeuner
  creneau: MealSlot = "dinner",
): Promise<OptionUrgence[]> {
  const toutes = await suggererRecettes(session, nbPersonnes);

  const filtrees = toutes
    .map((r) => ({
      ...r,
      totalMinutes: r.prepMinutes + r.cookMinutes,
    }))
    // Le plat d'urgence remplace le repas du moment (petit déjeuner, déjeuner ou dîner) :
    // une entrée seule ne remplace pas un dîner
    .filter((r) => r.totalMinutes <= maxMinutes && creneauxSeul(r).includes(creneau))
    .sort((a, b) => {
      if (a.utiliseUseSoon !== b.utiliseUseSoon) return a.utiliseUseSoon ? -1 : 1;
      return a.totalMinutes - b.totalMinutes;
    });

  return filtrees.slice(0, 3);
}

/**
 * Recettes assez rapides pour ce repas, faisables ou presque : l'écran les classe ensuite selon
 * le temps et le nombre de personnes choisis. Allergies et régimes sont déjà écartés.
 */
export async function optionsUrgence(
  session: SessionVerifiee,
  maxMinutes: number,
  creneau: MealSlot,
): Promise<OptionAClasser[]> {
  const recettes = await recettesAvecLimites(session);
  return recettes
    .map((r) => ({
      recipeId: r.id,
      name: r.title,
      minutes: r.prepMinutes + r.cookMinutes,
      useSoon: r.utiliseUseSoon,
      // Au-delà de PERSONNESMAX, l'ingrédient ne limite jamais
      limites: r.limites.filter((l) => l.personnes < PERSONNESMAX),
      possible: creneauxSeul(r).includes(creneau),
    }))
    .filter(
      (r) =>
        r.possible &&
        r.minutes <= maxMinutes &&
        r.limites.filter((l) => l.personnes < 1).length <= MANQUANTSMAX,
    )
    .map(({ recipeId, name, minutes, useSoon, limites }) => ({
      recipeId,
      name,
      minutes,
      useSoon,
      limites,
    }));
}
