import { prisma } from "@/lib/db";
import type { SessionVerifiee } from "@/lib/auth/garde";
import { ErreurApi } from "@/lib/erreurs";
import { lireChoix, type ChoixPetitDejeuner } from "@/lib/validation/petit-dejeuner";

// Le choix est une préférence du foyer : la famille la voit et la change dans « Préférences ».

export const CLEPETITDEJEUNER = "petit-dejeuner";

const EXPLICATIONS: Record<ChoixPetitDejeuner, string> = {
  sucré: "La famille prend un petit déjeuner, plutôt sucré.",
  salé: "La famille prend un petit déjeuner, plutôt salé.",
  "les deux": "La famille prend un petit déjeuner, sucré ou salé.",
  non: "La famille ne veut pas de petit déjeuner dans le menu.",
};

/** Choix du foyer de la session, ou null si la question n'a pas encore de réponse. */
export async function lirePetitDejeuner(
  session: SessionVerifiee,
): Promise<ChoixPetitDejeuner | null> {
  if (!session.householdId) return null;
  const preference = await prisma.learnedPreference.findFirst({
    where: { householdId: session.householdId, key: CLEPETITDEJEUNER, active: true },
    select: { value: true },
  });
  return lireChoix(preference?.value);
}

/** Retient ce que la famille a répondu, à Umi (agent) ou sur la page Menu (user). */
export async function enregistrerPetitDejeuner(
  session: SessionVerifiee,
  choix: ChoixPetitDejeuner,
  source: "agent" | "user",
): Promise<void> {
  const householdId = session.householdId;
  if (!householdId) throw new ErreurApi("FOYERMANQUANT");
  const data = {
    value: choix,
    explanation: EXPLICATIONS[choix],
    confidence: 1,
    source,
    active: true,
  };
  const existante = await prisma.learnedPreference.findFirst({
    where: { householdId, key: CLEPETITDEJEUNER },
    select: { id: true },
  });
  if (existante) {
    await prisma.learnedPreference.update({ where: { id: existante.id }, data });
  } else {
    await prisma.learnedPreference.create({
      data: { ...data, householdId, key: CLEPETITDEJEUNER },
    });
  }
}
