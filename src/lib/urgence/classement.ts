// Classement des plats du mode urgence, selon le temps et le nombre de personnes choisis à l'écran.
// Fonctions pures, sans accès à la base : l'écran les appelle à chaque changement.

export const PERSONNESMAX = 12;
/** Au-delà, ce n'est plus un dépannage mais de vraies courses. */
export const MANQUANTSMAX = 2;
const OPTIONSMAX = 3;

export type OptionAClasser = {
  recipeId: string;
  name: string;
  minutes: number;
  useSoon: boolean;
  // Ingrédients qui limitent le nombre de personnes servies
  limites: { ingredient: string; personnes: number }[];
};

export type OptionClassee = OptionAClasser & {
  // Ce qu'il faut encore trouver ; vide si tout est dans la cuisine
  manquants: string[];
};

/** D'abord les plats faisables, du plus rapide au plus long, puis ceux à qui il manque le moins. */
export function classerOptions(
  options: OptionAClasser[],
  minutes: number,
  personnes: number,
): OptionClassee[] {
  return options
    .filter((o) => o.minutes <= minutes)
    .map((o) => ({
      ...o,
      manquants: o.limites.filter((l) => l.personnes < personnes).map((l) => l.ingredient),
    }))
    .filter((o) => o.manquants.length <= MANQUANTSMAX)
    .sort(
      (a, b) =>
        a.manquants.length - b.manquants.length ||
        a.minutes - b.minutes ||
        Number(b.useSoon) - Number(a.useSoon),
    )
    .slice(0, OPTIONSMAX);
}
