import type { MealSlot } from "@prisma/client";
import { JOURSSEMAINE, type DebutMenu } from "./composition";
import { creneauDuMoment } from "./moment";
import { lundiCourant } from "./semaines";
import { dateDuJour } from "@/lib/foyer/age";
import { dateSansHeure } from "@/lib/validation/menu";

// Un menu préparé en cours de semaine commence au prochain repas : ni courses ni restes
// pour un jour déjà passé.

export type DebutSemaine = {
  // Premier repas de midi ou du soir ; absent quand la semaine est entière
  debut?: DebutMenu;
  // Premier matin à préparer (7 : plus aucun cette semaine)
  premierMatin: number;
};

const APRESLEMATIN: MealSlot[] = ["lunch", "dinner"];

export function debutDeSemaine(weekStart: Date, maintenant = new Date()): DebutSemaine {
  if (weekStart.toISOString().slice(0, 10) !== lundiCourant(maintenant)) return { premierMatin: 0 };
  const aujourdhui = dateSansHeure(dateDuJour(maintenant));
  const jour = Math.round((aujourdhui.getTime() - weekStart.getTime()) / (24 * 60 * 60 * 1000));
  const moment = creneauDuMoment(maintenant);
  return {
    debut: { jour, slot: moment === "dinner" ? "dinner" : "lunch" },
    premierMatin: Math.min(JOURSSEMAINE, APRESLEMATIN.includes(moment) ? jour + 1 : jour),
  };
}
