import { NextResponse } from "next/server";
import { z } from "zod";
import { exigerEcriture } from "@/lib/auth/garde";
import { gererErreur } from "@/lib/erreurs";
import { creneauUrgence, reorganiserUrgence } from "@/lib/planificateur/modification";
import { PERSONNESMAX } from "@/lib/urgence/classement";
import { lireCorps } from "@/lib/validation/requete";

const emergencySchema = z.strictObject({
  recipeId: z.uuid({ error: "Choisis une recette." }),
  // Le repas montré à l'écran : un choix fait à 11 h 59 reste un petit déjeuner à 12 h 01
  creneau: z.enum(["breakfast", "lunch", "dinner"]).optional(),
  // Choisi à l'écran (invités, absents) ; par défaut, tout le foyer
  personnes: z.number().int().min(1).max(PERSONNESMAX).optional(),
});

/**
 * POST /api/emergency : le plat rapide choisi remplace le repas du moment (petit déjeuner,
 * déjeuner ou dîner, selon l'heure) et le repas prévu glisse (EF-17, §11). Logique : reorganiserUrgence.
 */
export async function POST(requete: Request) {
  try {
    const session = await exigerEcriture();
    const { recipeId, creneau, personnes } = await lireCorps(requete, emergencySchema);
    const resultat = await reorganiserUrgence(
      session,
      recipeId,
      creneau ?? (await creneauUrgence(session)),
      personnes,
    );
    return NextResponse.json({
      plan: resultat.menu,
      list: resultat.liste,
      ancienneRecette: resultat.ancienneRecette,
      decale: resultat.decale,
      message: resultat.message,
    });
  } catch (erreur) {
    return gererErreur(erreur);
  }
}
