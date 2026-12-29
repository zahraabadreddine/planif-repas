import { NextResponse } from "next/server";
import { exigerEcriture } from "@/lib/auth/garde";
import { gererErreur } from "@/lib/erreurs";
import { enregistrerPetitDejeuner } from "@/lib/foyer/petit-dejeuner";
import { petitDejeunerSchema } from "@/lib/validation/petit-dejeuner";
import { lireCorps } from "@/lib/validation/requete";

/** PUT /api/household/breakfast : la famille dit si elle prend un petit déjeuner, et lequel. */
export async function PUT(requete: Request) {
  try {
    const session = await exigerEcriture();
    const { choix } = await lireCorps(requete, petitDejeunerSchema);
    await enregistrerPetitDejeuner(session, choix, "user");
    return NextResponse.json({ choix });
  } catch (erreur) {
    return gererErreur(erreur);
  }
}
