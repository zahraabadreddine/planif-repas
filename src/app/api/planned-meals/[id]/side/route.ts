import { NextResponse } from "next/server";
import { z } from "zod";
import { exigerEcriture } from "@/lib/auth/garde";
import { ErreurApi, gererErreur } from "@/lib/erreurs";
import { ajouterACote, retirerACote } from "@/lib/planificateur/a-cote";
import { remplacementSchema } from "@/lib/validation/repas";
import { lireCorps } from "@/lib/validation/requete";

type Contexte = { params: Promise<{ id: string }> };

async function lireId({ params }: Contexte): Promise<string> {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) throw new ErreurApi("INTROUVABLE");
  return id;
}

/** Garde une entrée, un accompagnement ou un dessert à côté du repas. */
export async function POST(requete: Request, contexte: Contexte) {
  try {
    const session = await exigerEcriture();
    const id = await lireId(contexte);
    const { recipeId } = await lireCorps(requete, remplacementSchema);
    const resultat = await ajouterACote(session, id, recipeId);
    return NextResponse.json({ plan: resultat.menu, list: resultat.liste }, { status: 201 });
  } catch (erreur) {
    return gererErreur(erreur);
  }
}

/** Retire ce plat à côté (l'identifiant est celui du plat ajouté, pas du repas). */
export async function DELETE(_requete: Request, contexte: Contexte) {
  try {
    const session = await exigerEcriture();
    const resultat = await retirerACote(session, await lireId(contexte));
    return NextResponse.json({ plan: resultat.menu, list: resultat.liste });
  } catch (erreur) {
    return gererErreur(erreur);
  }
}
