import type { CorpsErreur } from "@/lib/erreurs";

/** Message de l'API après un refus, ou un message simple si la réponse est illisible. */
export async function messageErreur(reponse: Response): Promise<string> {
  const corps = (await reponse.json().catch(() => null)) as CorpsErreur | null;
  const champs = Object.values(corps?.error.champs ?? {});
  return champs[0] ?? corps?.error.message ?? "Un problème est survenu. Réessaie.";
}
