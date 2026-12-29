import { prisma } from "@/lib/db";
import type { SessionVerifiee } from "@/lib/auth/garde";
import { chargerRecettes } from "@/lib/catalogue/recettes";
import { genererListe } from "@/lib/courses/generation";
import { ErreurApi } from "@/lib/erreurs";
import { listerMembres } from "@/lib/foyer/membres";
import { COURSEACOTE, estACote, roleACote, type RoleACote } from "./accompagnement";
import { TEMPSMAXSOIRSEMAINE } from "./composition";
import { coutPour, raisonRefus } from "./fete";
import {
  avecRepas,
  chargerContexte,
  exigerFoyer,
  versMenu,
  type MenuEnregistre,
} from "./generation";
import { restrictionsDuFoyer } from "./filtres";
import { semaineTerminee, type RepasRemplace } from "./modification";

// Garder une entrée, un accompagnement ou un dessert à côté d'un repas du menu. La famille
// décide ; le code vérifie allergies, équipement, temps et budget (règles 1, 2 et 3).

export type PlatACote = {
  repasId: string;
  repas: string;
  recetteId: string;
  titre: string;
  role: RoleACote;
  personnes: number;
  coutFcfa: number;
  // Ingrédients sans prix connu : exclus du coût, signalés à la famille
  sansPrix: string[];
};

async function chargerRepas(session: SessionVerifiee, repasId: string) {
  const repas = await prisma.plannedMeal.findFirst({
    where: { id: repasId, mealPlan: { householdId: exigerFoyer(session) } },
    include: {
      recipe: { select: { title: true } },
      mealPlan: { include: { meals: true } },
    },
  });
  if (!repas) throw new ErreurApi("INTROUVABLE");
  if (repas.mealPlan.status === "archived" || semaineTerminee(repas.mealPlan.weekStart)) {
    throw new ErreurApi("MENUARCHIVE");
  }
  if (repas.status !== "planned") {
    throw new ErreurApi("REPASINCOMPATIBLE", "Ce repas est déjà cuisiné : il ne change plus.");
  }
  return repas;
}

type RepasCharge = Awaited<ReturnType<typeof chargerRepas>>;

const estSoirDeSemaine = (repas: RepasCharge) =>
  repas.slot === "dinner" && repas.date.getUTCDay() >= 1 && repas.date.getUTCDay() <= 5;

/** Vérifie et chiffre le plat à côté, sans rien enregistrer. */
async function preparer(session: SessionVerifiee, repasId: string, recetteId: string) {
  const repas = await chargerRepas(session, repasId);
  if (repas.course || repas.slot === "breakfast") {
    throw new ErreurApi(
      "REPASINCOMPATIBLE",
      "Une entrée s'ajoute à côté du plat d'un déjeuner ou d'un dîner ordinaire.",
    );
  }
  const [[recette], membres, contexte] = await Promise.all([
    chargerRecettes(recetteId),
    listerMembres(session),
    chargerContexte(exigerFoyer(session), repas.mealPlan.weekStart),
  ]);
  if (!recette) throw new ErreurApi("INTROUVABLE");
  const role = roleACote(recette.tags);
  if (!role) {
    throw new ErreurApi(
      "REPASINCOMPATIBLE",
      `« ${recette.title} » est un plat complet : il ne se sert pas à côté d'un autre.`,
    );
  }
  const refus = raisonRefus(recette, restrictionsDuFoyer(membres), contexte.equipement);
  if (refus) throw new ErreurApi("REPASINCOMPATIBLE", refus);

  const memeMoment = repas.mealPlan.meals.filter(
    (m) => m.slot === repas.slot && m.date.getTime() === repas.date.getTime(),
  );
  if (memeMoment.some((m) => m.recipeId === recetteId)) {
    throw new ErreurApi("REPASINCOMPATIBLE", `« ${recette.title} » est déjà à ce repas.`);
  }
  if (estSoirDeSemaine(repas) && recette.prepMinutes + recette.cookMinutes > TEMPSMAXSOIRSEMAINE) {
    throw new ErreurApi(
      "REPASINCOMPATIBLE",
      `« ${recette.title} » prend plus de ${TEMPSMAXSOIRSEMAINE} minutes : garde-la pour un midi ou le week-end.`,
    );
  }

  // Un dîner cuisiné en double compte aussi le midi du lendemain : ici, seulement ce repas
  const reste = repas.mealPlan.meals.find((m) => m.leftoverFromId === repas.id);
  const personnes = Math.max(1, repas.servings - (reste?.servings ?? 0));
  const { coutFcfa, sansPrix } = coutPour(recette, personnes, new Date());
  if (repas.mealPlan.estimatedCostFcfa + coutFcfa > contexte.budgetFcfa) {
    throw new ErreurApi(
      "BUDGETDEPASSE",
      `Avec « ${recette.title} », la semaine dépasse ton budget.`,
    );
  }
  const plat: PlatACote = {
    repasId,
    repas: repas.recipe.title,
    recetteId,
    titre: recette.title,
    role,
    personnes,
    coutFcfa,
    sansPrix,
  };
  return { plat, repas };
}

/** Ce que la famille verra avant de décider ; une erreur claire si le plat ne convient pas. */
export async function chiffrerACote(
  session: SessionVerifiee,
  repasId: string,
  recetteId: string,
): Promise<PlatACote> {
  return (await preparer(session, repasId, recetteId)).plat;
}

async function relire(session: SessionVerifiee, repas: RepasCharge): Promise<RepasRemplace> {
  // Un menu validé : la liste de courses suit
  const liste =
    repas.mealPlan.status === "active" ? await genererListe(session, repas.mealPlanId) : null;
  const enregistre = await prisma.mealPlan.findFirst({
    where: { id: repas.mealPlanId, householdId: exigerFoyer(session) },
    include: avecRepas,
  });
  if (!enregistre) throw new ErreurApi("ERREURSERVEUR");
  const menu: MenuEnregistre = versMenu(enregistre);
  return { menu, liste };
}

/** La famille garde le plat à côté du repas : tout est revérifié avant d'enregistrer. */
export async function ajouterACote(
  session: SessionVerifiee,
  repasId: string,
  recetteId: string,
): Promise<RepasRemplace> {
  const { plat, repas } = await preparer(session, repasId, recetteId);
  await prisma.$transaction([
    prisma.plannedMeal.create({
      data: {
        mealPlanId: repas.mealPlanId,
        recipeId: recetteId,
        date: repas.date,
        slot: repas.slot,
        servings: plat.personnes,
        course: COURSEACOTE,
      },
    }),
    prisma.mealPlan.update({
      where: { id: repas.mealPlanId },
      data: { estimatedCostFcfa: { increment: plat.coutFcfa } },
    }),
  ]);
  return relire(session, repas);
}

/** Retire un plat gardé à côté ; un repas ordinaire ou de fête ne se retire jamais ainsi. */
export async function retirerACote(
  session: SessionVerifiee,
  repasId: string,
): Promise<RepasRemplace> {
  const repas = await chargerRepas(session, repasId);
  if (!estACote(repas)) {
    throw new ErreurApi("REPASINCOMPATIBLE", "Seul un plat ajouté à côté peut être retiré.");
  }
  const [recette] = await chargerRecettes(repas.recipeId);
  const coutFcfa = recette ? coutPour(recette, repas.servings, new Date()).coutFcfa : 0;
  await prisma.$transaction([
    prisma.plannedMeal.delete({ where: { id: repas.id } }),
    prisma.mealPlan.update({
      where: { id: repas.mealPlanId },
      data: { estimatedCostFcfa: Math.max(0, repas.mealPlan.estimatedCostFcfa - coutFcfa) },
    }),
  ]);
  return relire(session, repas);
}
