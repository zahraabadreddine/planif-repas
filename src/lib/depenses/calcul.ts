import { meilleurPrix, type ReleveDuLieu } from "@/lib/catalogue/cout";

// Dépenses du foyer (tableau de bord). Règle 3 : tous les montants sont calculés par le code.

/** Mouvement de stock qui correspond à un achat, ou à un article de la liste décoché. */
export type MouvementAchat = {
  grams: number;
  createdAt: Date;
  releves: ReleveDuLieu[];
};

export type AchatEstime = {
  date: string;
  // 1 pour un achat, -1 pour un article décoché
  nombre: number;
  // null : aucun prix connu, l'achat est compté mais pas son montant
  montantFcfa: number | null;
};

/** Le prix payé n'est pas saisi : on l'estime au meilleur prix, comme sur la liste de courses. */
export function estimerAchat(mouvement: MouvementAchat, maintenant: Date): AchatEstime {
  const prix = meilleurPrix(mouvement.releves, maintenant);
  return {
    date: mouvement.createdAt.toISOString(),
    nombre: mouvement.grams < 0 ? -1 : 1,
    montantFcfa: prix ? Math.round((mouvement.grams / 1000) * prix.fcfaParKg) : null,
  };
}

export type CommandeDepense = { total: number; livraison: number; statut: string };

/** Une commande annulée n'est pas une dépense. */
export const estDepense = (commande: { statut: string }) => commande.statut !== "cancelled";

export type TotauxDepenses = {
  nbAchats: number;
  achatsFcfa: number;
  achatsSansPrix: number;
  deliveryFcfa: number;
  fraisLivraisonFcfa: number;
  totalFcfa: number;
};

const somme = <T>(elements: T[], valeur: (element: T) => number) =>
  elements.reduce((total, element) => total + valeur(element), 0);

export function totauxDepenses(
  achats: AchatEstime[],
  commandes: CommandeDepense[],
): TotauxDepenses {
  const payees = commandes.filter(estDepense);
  const sansPrix = achats.filter((a) => a.montantFcfa === null);
  // Un article coché un mois puis décoché le mois suivant ne donne jamais un total négatif
  const achatsFcfa = Math.max(
    0,
    somme(achats, (a) => a.montantFcfa ?? 0),
  );
  const deliveryFcfa = somme(payees, (c) => c.total);
  return {
    nbAchats: Math.max(
      0,
      somme(achats, (a) => a.nombre),
    ),
    achatsFcfa,
    achatsSansPrix: Math.max(
      0,
      somme(sansPrix, (a) => a.nombre),
    ),
    deliveryFcfa,
    fraisLivraisonFcfa: somme(payees, (c) => c.livraison),
    totalFcfa: achatsFcfa + deliveryFcfa,
  };
}
