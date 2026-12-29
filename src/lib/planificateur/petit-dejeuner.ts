import type { ChoixPetitDejeuner } from "@/lib/validation/petit-dejeuner";
import { JOURSSEMAINE, estJourDeSemaine, type Candidat } from "./composition";

// Petits déjeuners de la semaine, composés par le code (règle 3) à côté des midis et des soirs.
// Les candidates ont déjà passé les filtres durs (allergies, régimes, équipement).

/** Un matin de semaine, préparation et cuisson comprises. */
export const TEMPSMAXMATINSEMAINE = 30;

export const GOUTS = ["sucré", "salé"] as const;
export type Gout = (typeof GOUTS)[number];

/** Goût d'une recette du matin, d'après son étiquette. */
export function goutDe(tags: string[]): Gout | null {
  return GOUTS.find((gout) => tags.includes(gout)) ?? null;
}

export type CandidatMatin = Candidat & { gout: Gout | null };

export type PetitDejeunerCompose = { jour: number; recetteId: string; coutFcfa: number };

export type PetitsDejeuners = {
  repas: PetitDejeunerCompose[];
  totalFcfa: number;
  // Vrai si un matin a dû prendre l'autre goût, faute de recettes adaptées
  autreGout: boolean;
};

/** Le goût voulu un jour donné ; « les deux » alterne sucré et salé. */
const goutDuJour = (choix: Exclude<ChoixPetitDejeuner, "non">, jour: number): Gout =>
  choix === "les deux" ? GOUTS[jour % 2] : choix;

export const matinPossible = (minutes: number, weekStart: Date, jour: number) =>
  !estJourDeSemaine(weekStart, jour) || minutes <= TEMPSMAXMATINSEMAINE;

type Options = {
  personnes: number;
  weekStart: Date;
  choix: Exclude<ChoixPetitDejeuner, "non">;
  // Recettes déjà servies à midi ou le soir : évitées le matin quand c'est possible
  dejaServies?: Set<string>;
  // Premier matin à préparer, quand la semaine est déjà commencée
  premierJour?: number;
  // Au moins cher plutôt qu'au plus varié
  economique?: boolean;
};

/**
 * Un petit déjeuner par jour, dans l'ordre des candidates. Une recette peut revenir, mais jamais
 * deux jours de suite. Renvoie null s'il est impossible de remplir les sept matins.
 */
export function composerPetitsDejeuners(
  candidats: CandidatMatin[],
  options: Options,
): PetitsDejeuners | null {
  const { personnes, weekStart, choix, dejaServies = new Set<string>(), economique } = options;
  const { premierJour = 0 } = options;
  const matin = candidats.filter((c) => c.mealTypes.includes("breakfast") && c.gout !== null);
  const servies = new Map<string, number>();
  const repas: PetitDejeunerCompose[] = [];
  let autreGout = false;

  for (let jour = premierJour; jour < JOURSSEMAINE; jour++) {
    const hier = repas.at(-1)?.recetteId;
    const possibles = matin.filter(
      (c) => c.id !== hier && matinPossible(c.minutes, weekStart, jour),
    );
    const voulu = goutDuJour(choix, jour);
    const duGout = possibles.filter((c) => c.gout === voulu);
    const retenus = duGout.length > 0 ? duGout : possibles;
    if (retenus.length === 0) return null;
    if (duGout.length === 0) autreGout = true;

    // Tri stable : à égalité, l'ordre du score est gardé
    const [choisi] = [...retenus].sort((a, b) =>
      economique
        ? a.coutParPortionFcfa - b.coutParPortionFcfa
        : (servies.get(a.id) ?? 0) - (servies.get(b.id) ?? 0) ||
          Number(dejaServies.has(a.id)) - Number(dejaServies.has(b.id)),
    );
    servies.set(choisi.id, (servies.get(choisi.id) ?? 0) + 1);
    repas.push({ jour, recetteId: choisi.id, coutFcfa: choisi.coutParPortionFcfa * personnes });
  }
  return { repas, totalFcfa: repas.reduce((total, r) => total + r.coutFcfa, 0), autreGout };
}
