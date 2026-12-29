import { prisma } from "@/lib/db";
import type { SessionVerifiee } from "@/lib/auth/garde";
import { ErreurApi } from "@/lib/erreurs";
import { chargerRecettes, type LigneRecette } from "@/lib/catalogue/recettes";
import { genererListe, type ListeEnregistree } from "@/lib/courses/generation";
import { listerMembres } from "@/lib/foyer/membres";
import { COURSEACOTE, creneauxSeul, estACote, estPlatDeFete, roleACote } from "./accompagnement";
import {
  cuisineEnDouble,
  type Candidat,
  type MenuCompose,
  type ParametresComposition,
  type RepasCompose,
} from "./composition";
import { equipementManquant, incompatibilites, restrictionsDuFoyer } from "./filtres";
import {
  avecRepas,
  chargerContexte,
  exigerFoyer,
  ingredientsAFiltrer,
  versCandidate,
  versMenu,
  type MenuEnregistre,
} from "./generation";
import {
  NOUVEAUREPAS,
  changerPortionsRepas,
  decalerDejeuners,
  decalerDiners,
  echangerRepas,
  versMenuVerifiable,
  type Creneau,
  type RepasPlace,
} from "./reorganisation";
import {
  cleCreneau,
  verifierMenu,
  type CodeProbleme,
  type Probleme,
  type RecetteAVerifier,
} from "./verification";
import { dateDuJour } from "@/lib/foyer/age";
import { dateSansHeure } from "@/lib/validation/menu";
import type { MealSlot } from "@prisma/client";
import { JOURSSEMAINE } from "./composition";
import { MOMENTS, creneauDuMoment, quandCuisiner } from "./moment";
import { TEMPSMAXMATINSEMAINE, matinPossible } from "./petit-dejeuner";
import { lundiCourant } from "./semaines";

// Remplacement d'un repas du menu (EF-06). L'utilisatrice choisit, le code revérifie
// allergies, régimes, créneau, temps et budget avant d'enregistrer (règles 1 et 2).

export type RepasRemplace = { menu: MenuEnregistre; liste: ListeEnregistree | null };

type RepasPlan = {
  id: string;
  recipeId: string;
  date: Date;
  slot: "breakfast" | "lunch" | "dinner";
  servings: number;
  leftoverFromId: string | null;
  status?: "planned" | "cooked" | "skipped" | "replaced";
};

type Modification = {
  id: string;
  recipeId: string;
  servings: number;
  leftoverFromId: string | null;
};

const MSPARJOUR = 24 * 60 * 60 * 1000;

/** Reste d'un dîner : tout repas qui pointe vers lui. */
const resteDuDiner = (repas: RepasPlan[], dinerId: string) =>
  repas.find((r) => r.leftoverFromId === dinerId);

/** Repas du plan, ordonnés par jour puis déjeuner avant dîner. */
function ordonner(repas: RepasPlan[]): RepasPlan[] {
  return [...repas].sort(
    (a, b) => a.date.getTime() - b.date.getTime() || (a.slot === "lunch" ? -1 : 1),
  );
}

/**
 * Repas modifiés par le remplacement : le repas choisi et, selon le cas,
 * le reste du lendemain ou le dîner de la veille.
 */
function appliquerRemplacement(
  repas: RepasPlan[],
  cible: RepasPlan,
  recette: Candidat,
  personnes: number,
  weekStart: Date,
): Modification[] {
  const reste = resteDuDiner(repas, cible.id);
  if (reste) {
    const jour = Math.round((cible.date.getTime() - weekStart.getTime()) / MSPARJOUR);
    if (cuisineEnDouble(recette, jour)) {
      return [
        { id: cible.id, recipeId: recette.id, servings: cible.servings, leftoverFromId: null },
        { id: reste.id, recipeId: recette.id, servings: reste.servings, leftoverFromId: cible.id },
      ];
    }
    // La nouvelle recette ne se mange pas à midi : le reste devient un déjeuner ordinaire
    return [
      { id: cible.id, recipeId: recette.id, servings: personnes, leftoverFromId: null },
      { id: reste.id, recipeId: reste.recipeId, servings: personnes, leftoverFromId: null },
    ];
  }
  if (cible.leftoverFromId) {
    // Le dîner d'origine n'est plus cuisiné en double
    const diner = repas.find((r) => r.id === cible.leftoverFromId);
    return [
      { id: cible.id, recipeId: recette.id, servings: personnes, leftoverFromId: null },
      ...(diner
        ? [{ id: diner.id, recipeId: diner.recipeId, servings: personnes, leftoverFromId: null }]
        : []),
    ];
  }
  return [{ id: cible.id, recipeId: recette.id, servings: cible.servings, leftoverFromId: null }];
}

function versMenuCompose(
  repas: RepasPlan[],
  modifications: Modification[],
  recettes: Map<string, RecetteAVerifier>,
  weekStart: Date,
): MenuCompose {
  const apres = ordonner(repas).map((r) => ({
    ...r,
    ...(modifications.find((m) => m.id === r.id) ?? {}),
  }));
  const composes: RepasCompose[] = apres.map((r) => {
    const reste = r.leftoverFromId !== null;
    return {
      jour: Math.round((r.date.getTime() - weekStart.getTime()) / MSPARJOUR),
      slot: r.slot === "lunch" ? "lunch" : "dinner",
      recetteId: r.recipeId,
      portions: r.servings,
      resteDe: reste ? apres.findIndex((d) => d.id === r.leftoverFromId) : null,
      coutFcfa: reste ? 0 : (recettes.get(r.recipeId)?.coutParPortionFcfa ?? 0) * r.servings,
    };
  });
  return {
    repas: composes,
    totalFcfa: composes.reduce((total, r) => total + r.coutFcfa, 0),
    principauxRepetes: [],
  };
}

function codeApi(codes: CodeProbleme[]): "REPASINCOMPATIBLE" | "BUDGETDEPASSE" | "ERREURSERVEUR" {
  if (codes.every((c) => c === "BUDGETDEPASSE")) return "BUDGETDEPASSE";
  const recette: CodeProbleme[] = ["INCOMPATIBLE", "CRENEAU", "TEMPSDEPASSE", "RECETTEREPETEE"];
  return codes.every((c) => recette.includes(c) || c === "BUDGETDEPASSE")
    ? "REPASINCOMPATIBLE"
    : "ERREURSERVEUR";
}

/** Remplace la recette d'un repas du menu ; la liste de courses est refaite si le menu est actif. */
/**
 * Repas de la semaine ordinaire (midi et soir). Les plats d'un repas de fête ont leur propre
 * vérification et leur budget, et les petits déjeuners ont leurs propres règles : la semaine
 * (temps, recettes répétées, décalages) les met de côté et n'y touche jamais.
 */
export function repasDeLaSemaine<T extends { course?: string | null; slot?: string }>(
  repas: T[],
): T[] {
  return repas.filter((r) => !r.course && r.slot !== "breakfast");
}

const PLATDEFETE = "Un plat du repas de fête se change avec Umi, dans le menu de fête.";
const PLATACOTE = "Ce plat est à côté du repas : retire-le, puis choisis-en un autre.";
const messageCourse = (repas: { course?: string | null }) =>
  estACote(repas) ? PLATACOTE : PLATDEFETE;

/** Plats qui ne se réorganisent pas avec la semaine, mais comptent dans son budget. */
const estHorsSemaine = (repas: { course?: string | null; slot?: string }) =>
  estACote(repas) || repas.slot === "breakfast";

/** Coût des petits déjeuners et des plats gardés à côté. */
function coutHorsSemaine(
  repas: { recipeId: string; servings: number; course?: string | null; slot?: string }[],
  candidates: RecetteAVerifier[],
): number {
  const couts = new Map(candidates.map((c) => [c.id, c.coutParPortionFcfa]));
  return repas
    .filter(estHorsSemaine)
    .reduce((total, r) => total + (couts.get(r.recipeId) ?? 0) * r.servings, 0);
}

/**
 * Créneaux du menu avant la modification. Un menu préparé en cours de semaine commence aujourd'hui,
 * et un repas de fête prend la place d'un repas ordinaire : la semaine n'a pas toujours 14 repas.
 */
function creneauxDuPlan(repas: { date: Date; slot: string }[], weekStart: Date): Set<string> {
  return new Set(
    repas.map((r) =>
      cleCreneau(Math.round((r.date.getTime() - weekStart.getTime()) / MSPARJOUR), r.slot),
    ),
  );
}

/**
 * Recettes déjà cuisinées plusieurs fois dans la semaine (un plat d'urgence, par exemple).
 * Elles restent acceptées, sinon plus aucun repas de cette semaine ne pourrait être modifié.
 */
export function recettesRepetees(
  repas: { recipeId: string; leftoverFromId: string | null }[],
): Set<string> {
  const cuisinees = repas.filter((r) => r.leftoverFromId === null).map((r) => r.recipeId);
  return new Set(cuisinees.filter((id, indice) => cuisinees.indexOf(id) !== indice));
}

const PETITDEJEUNER =
  "Un petit déjeuner ne se déplace pas et garde ses portions : tu peux changer sa recette.";

export async function remplacerRepas(
  session: SessionVerifiee,
  repasId: string,
  recetteId: string,
  // Mode urgence : le plat choisi peut déjà être au menu un autre jour
  options: { repetitionAcceptee?: boolean } = {},
): Promise<RepasRemplace> {
  const householdId = exigerFoyer(session);
  const cible = await prisma.plannedMeal.findFirst({
    where: { id: repasId, mealPlan: { householdId } },
    include: { mealPlan: { include: { meals: true } } },
  });
  if (!cible) throw new ErreurApi("INTROUVABLE");
  const plan = cible.mealPlan;
  if (plan.status === "archived" || semaineTerminee(plan.weekStart)) {
    throw new ErreurApi("MENUARCHIVE");
  }
  if (cible.status && cible.status !== "planned") {
    throw new ErreurApi("REPASINCOMPATIBLE", "Un repas déjà cuisiné ne peut plus être remplacé.");
  }
  if (cible.course) throw new ErreurApi("REPASINCOMPATIBLE", messageCourse(cible));

  const [catalogue, membres, contexte] = await Promise.all([
    chargerRecettes(),
    listerMembres(session),
    chargerContexte(householdId, plan.weekStart),
  ]);
  const nouvelle = catalogue.find((r) => r.id === recetteId);
  if (!nouvelle) throw new ErreurApi("INTROUVABLE");
  if (cible.slot === "breakfast") {
    return remplacerPetitDejeuner(session, cible, plan, nouvelle, membres, contexte);
  }
  const role = roleACote(nouvelle.tags);
  if (role) {
    throw new ErreurApi(
      "REPASINCOMPATIBLE",
      `« ${nouvelle.title} » ne fait pas un repas (${role}) : ajoute-le plutôt à côté du plat.`,
    );
  }

  const restrictions = restrictionsDuFoyer(membres);
  if (
    incompatibilites(ingredientsAFiltrer(nouvelle), restrictions).length > 0 ||
    equipementManquant(nouvelle.tags, contexte.equipement).length > 0
  ) {
    throw new ErreurApi("REPASINCOMPATIBLE");
  }

  const maintenant = new Date();
  const auMenu = new Set(plan.meals.map((m) => m.recipeId));
  const candidates = catalogue.map((r) => versCandidate(r, maintenant, auMenu.has(r.id)));
  const horsSemaineFcfa = coutHorsSemaine(plan.meals, candidates);
  const repas = ordonner(repasDeLaSemaine(plan.meals));
  const personnes = Math.max(1, membres.length);
  const candidate = candidates.find((c) => c.id === recetteId);
  if (!candidate) throw new ErreurApi("ERREURSERVEUR");

  const modifications = appliquerRemplacement(repas, cible, candidate, personnes, plan.weekStart);
  const parametres: ParametresComposition = {
    personnes,
    weekStart: plan.weekStart,
    budgetFcfa: contexte.budgetFcfa - horsSemaineFcfa,
  };
  const menu = versMenuCompose(
    repas,
    modifications,
    new Map(candidates.map((c) => [c.id, c])),
    plan.weekStart,
  );
  // Des portions ont pu être changées par la famille (invités) : elles restent acceptées
  const repetitionsAcceptees = recettesRepetees(repas);
  if (options.repetitionAcceptee) repetitionsAcceptees.add(recetteId);
  const problemes = verifierMenu(menu, candidates, restrictions, parametres, {
    portionsLibres: true,
    repetitionsAcceptees,
    creneauxAttendus: creneauxDuPlan(repas, plan.weekStart),
  });
  if (problemes.length > 0) {
    const code = codeApi(problemes.map((p) => p.code));
    // La famille sait pourquoi : « Le dîner du jour 2 prend plus de 60 minutes. »
    const message =
      code === "REPASINCOMPATIBLE"
        ? problemes.find((p) => p.code !== "BUDGETDEPASSE")?.message
        : undefined;
    throw new ErreurApi(code, message);
  }

  await prisma.$transaction([
    ...modifications.map((m) =>
      prisma.plannedMeal.update({
        where: { id: m.id },
        data: { recipeId: m.recipeId, servings: m.servings, leftoverFromId: m.leftoverFromId },
      }),
    ),
    prisma.mealPlan.update({
      where: { id: plan.id },
      data: { estimatedCostFcfa: menu.totalFcfa + horsSemaineFcfa },
    }),
  ]);

  const liste = plan.status === "active" ? await genererListe(session, plan.id) : null;
  const enregistre = await prisma.mealPlan.findFirst({
    where: { id: plan.id, householdId },
    include: avecRepas,
  });
  if (!enregistre) throw new ErreurApi("ERREURSERVEUR");
  return { menu: versMenu(enregistre), liste };
}

/** Change la recette d'un petit déjeuner : allergies, temps du matin, répétition et budget. */
async function remplacerPetitDejeuner(
  session: SessionVerifiee,
  cible: RepasPlan,
  plan: PlanEntier & { estimatedCostFcfa: number },
  nouvelle: LigneRecette,
  membres: Awaited<ReturnType<typeof listerMembres>>,
  contexte: Awaited<ReturnType<typeof chargerContexte>>,
): Promise<RepasRemplace> {
  const refuser = (message: string) => new ErreurApi("REPASINCOMPATIBLE", message);
  if (!creneauxSeul(nouvelle).includes("breakfast")) {
    throw refuser(`« ${nouvelle.title} » ne se mange pas au petit déjeuner.`);
  }
  if (
    incompatibilites(ingredientsAFiltrer(nouvelle), restrictionsDuFoyer(membres)).length > 0 ||
    equipementManquant(nouvelle.tags, contexte.equipement).length > 0
  ) {
    throw new ErreurApi("REPASINCOMPATIBLE");
  }
  const jour = Math.round((cible.date.getTime() - plan.weekStart.getTime()) / MSPARJOUR);
  const maintenant = new Date();
  const candidate = versCandidate(nouvelle, maintenant);
  if (!matinPossible(candidate.minutes, plan.weekStart, jour)) {
    throw refuser(
      `« ${nouvelle.title} » prend plus de ${TEMPSMAXMATINSEMAINE} minutes : garde-la pour le week-end.`,
    );
  }
  const voisin = plan.meals.some(
    (m) =>
      m.id !== cible.id &&
      m.slot === "breakfast" &&
      m.recipeId === nouvelle.id &&
      Math.abs(m.date.getTime() - cible.date.getTime()) === MSPARJOUR,
  );
  if (voisin)
    throw refuser(`« ${nouvelle.title} » est déjà prévu la veille ou le lendemain matin.`);

  const [ancienne] = await chargerRecettes(cible.recipeId);
  const ancienFcfa = ancienne
    ? versCandidate(ancienne, maintenant).coutParPortionFcfa * cible.servings
    : 0;
  const totalFcfa =
    Math.max(0, plan.estimatedCostFcfa - ancienFcfa) +
    candidate.coutParPortionFcfa * cible.servings;
  // Un choix moins cher reste possible même si la semaine dépasse déjà le budget
  if (totalFcfa > contexte.budgetFcfa && totalFcfa > plan.estimatedCostFcfa) {
    throw new ErreurApi("BUDGETDEPASSE");
  }

  await prisma.$transaction([
    prisma.plannedMeal.update({ where: { id: cible.id }, data: { recipeId: nouvelle.id } }),
    prisma.mealPlan.update({ where: { id: plan.id }, data: { estimatedCostFcfa: totalFcfa } }),
  ]);
  return relire(session, plan);
}

// ---------------------------------------------------------------------------
// Réorganisation demandée par la famille (EF-07, mode urgence) : déplacer ou échanger un repas,
// changer les portions, décaler les dîners. Le code calcule la nouvelle semaine puis la revérifie
// entièrement (allergies, temps du soir, créneaux, restes, budget) avant d'enregistrer (règle 1).
// ---------------------------------------------------------------------------

type PlanEntier = {
  id: string;
  weekStart: Date;
  status: "draft" | "active" | "archived";
  meals: RepasPlan[];
};

type PlanAModifier = PlanEntier & {
  // Repas ordinaires de midi et du soir, les seuls qui se réorganisent
  meals: RepasPlan[];
  // Petits déjeuners et plats gardés à côté : ils ne bougent pas, mais comptent dans le budget
  horsSemaine: RepasPlan[];
};

/** Un menu de la base, prêt à être réorganisé. */
function versPlanAModifier<
  T extends Omit<PlanAModifier, "meals" | "horsSemaine"> & {
    meals: (RepasPlan & { course?: string | null })[];
  },
>(menu: T): PlanAModifier {
  return {
    ...menu,
    meals: repasDeLaSemaine(menu.meals),
    horsSemaine: menu.meals.filter(estHorsSemaine),
  };
}

const jourDuMenu = (plan: PlanAModifier, date: Date) =>
  Math.round((date.getTime() - plan.weekStart.getTime()) / MSPARJOUR);

const dateDuMenu = (plan: PlanAModifier, jour: number) =>
  new Date(plan.weekStart.getTime() + jour * MSPARJOUR);

function versPlaces(plan: PlanAModifier): RepasPlace[] {
  return plan.meals.map((r) => ({
    id: r.id,
    recipeId: r.recipeId,
    jour: jourDuMenu(plan, r.date),
    slot: r.slot,
    servings: r.servings,
    leftoverFromId: r.leftoverFromId,
  }));
}

/** Ce qu'il faut pour revérifier une semaine modifiée : catalogue, restrictions, budget. */
async function chargerPourModifier(session: SessionVerifiee, plan: PlanAModifier) {
  const householdId = exigerFoyer(session);
  if (plan.status === "archived" || semaineTerminee(plan.weekStart)) {
    throw new ErreurApi("MENUARCHIVE");
  }
  const [catalogue, membres, contexte] = await Promise.all([
    chargerRecettes(),
    listerMembres(session),
    chargerContexte(householdId, plan.weekStart),
  ]);
  const maintenant = new Date();
  const auMenu = new Set(plan.meals.map((m) => m.recipeId));
  const candidates = catalogue.map((r) => versCandidate(r, maintenant, auMenu.has(r.id)));
  const horsSemaineFcfa = coutHorsSemaine(plan.horsSemaine, candidates);
  const parametres: ParametresComposition = {
    personnes: Math.max(1, membres.length),
    weekStart: plan.weekStart,
    budgetFcfa: contexte.budgetFcfa - horsSemaineFcfa,
  };
  return {
    catalogue,
    candidates,
    horsSemaineFcfa,
    restrictions: restrictionsDuFoyer(membres),
    equipement: contexte.equipement,
    parametres,
    repetitionsAcceptees: recettesRepetees(plan.meals),
    creneauxAttendus: creneauxDuPlan(plan.meals, plan.weekStart),
  };
}

type Verification = Awaited<ReturnType<typeof chargerPourModifier>>;

/** Erreur lisible pour la famille : le premier problème trouvé par la vérification. */
function erreurDeVerification(problemes: Probleme[]): ErreurApi {
  if (problemes.every((p) => p.code === "BUDGETDEPASSE")) return new ErreurApi("BUDGETDEPASSE");
  const probleme = problemes.find((p) => p.code !== "BUDGETDEPASSE") ?? problemes[0];
  return new ErreurApi("REPASINCOMPATIBLE", probleme.message);
}

/** Revérifie toute la semaine ; renvoie son coût (plats à côté compris) ou lève une erreur claire. */
function verifierSemaine(places: RepasPlace[], verif: Verification): { totalFcfa: number } {
  const couts = new Map(verif.candidates.map((c) => [c.id, c.coutParPortionFcfa]));
  const menu = versMenuVerifiable(places, (id) => couts.get(id) ?? 0);
  const problemes = verifierMenu(menu, verif.candidates, verif.restrictions, verif.parametres, {
    portionsLibres: true,
    repetitionsAcceptees: verif.repetitionsAcceptees,
    creneauxAttendus: verif.creneauxAttendus,
  });
  if (problemes.length > 0) throw erreurDeVerification(problemes);
  return { totalFcfa: menu.totalFcfa + verif.horsSemaineFcfa };
}

/** Enregistre la nouvelle semaine en une transaction : seuls les repas changés sont écrits. */
async function enregistrerSemaine(
  plan: PlanAModifier,
  avant: RepasPlace[],
  apres: RepasPlace[],
  retires: string[],
  totalFcfa: number,
) {
  const avantParId = new Map(avant.map((r) => [r.id, r]));
  // Un repas déjà cuisiné (ou passé) appartient à l'historique : il ne bouge plus
  const statuts = new Map(plan.meals.map((r) => [r.id, r.status ?? "planned"]));
  const fige = (id: string) => statuts.has(id) && statuts.get(id) !== "planned";
  const change = (r: RepasPlace) => {
    const a = avantParId.get(r.id);
    return (
      !a ||
      a.recipeId !== r.recipeId ||
      a.jour !== r.jour ||
      a.slot !== r.slot ||
      a.servings !== r.servings ||
      a.leftoverFromId !== r.leftoverFromId
    );
  };
  if (apres.some((r) => change(r) && fige(r.id)) || retires.some(fige)) {
    throw new ErreurApi(
      "REPASINCOMPATIBLE",
      "Un repas déjà cuisiné ne peut plus être déplacé ni modifié.",
    );
  }
  await prisma.$transaction([
    ...apres.filter(change).map((r) => {
      const data = {
        recipeId: r.recipeId,
        date: dateDuMenu(plan, r.jour),
        slot: r.slot,
        servings: r.servings,
        leftoverFromId: r.leftoverFromId,
      };
      return r.id === NOUVEAUREPAS
        ? prisma.plannedMeal.create({ data: { ...data, mealPlanId: plan.id } })
        : prisma.plannedMeal.update({ where: { id: r.id }, data });
    }),
    ...(retires.length > 0
      ? [prisma.plannedMeal.deleteMany({ where: { id: { in: retires }, mealPlanId: plan.id } })]
      : []),
    prisma.mealPlan.update({ where: { id: plan.id }, data: { estimatedCostFcfa: totalFcfa } }),
  ]);
}

/** Après une modification, la liste de courses d'un menu actif est refaite. */
async function relire(session: SessionVerifiee, plan: PlanEntier): Promise<RepasRemplace> {
  const householdId = exigerFoyer(session);
  const liste = plan.status === "active" ? await genererListe(session, plan.id) : null;
  const enregistre = await prisma.mealPlan.findFirst({
    where: { id: plan.id, householdId },
    include: avecRepas,
  });
  if (!enregistre) throw new ErreurApi("ERREURSERVEUR");
  return { menu: versMenu(enregistre), liste };
}

/** Repas du foyer de la session et son menu ; un repas d'un autre foyer est introuvable. */
async function chargerRepas(session: SessionVerifiee, repasId: string) {
  const cible = await prisma.plannedMeal.findFirst({
    where: { id: repasId, mealPlan: { householdId: exigerFoyer(session) } },
    include: { mealPlan: { include: { meals: true } } },
  });
  if (!cible) throw new ErreurApi("INTROUVABLE");
  if (cible.course) throw new ErreurApi("REPASINCOMPATIBLE", messageCourse(cible));
  if (cible.slot === "breakfast") throw new ErreurApi("REPASINCOMPATIBLE", PETITDEJEUNER);
  return {
    cible,
    plan: versPlanAModifier(cible.mealPlan),
    // Créneaux de fête, que les repas ordinaires ne peuvent pas occuper
    fete: cible.mealPlan.meals.filter(estPlatDeFete),
  };
}

/**
 * Déplace un repas à une autre date ou un autre créneau de la semaine. Si la place est prise,
 * les deux repas échangent leur place ; un dîner cuisiné en double emmène son reste.
 */
export async function deplacerRepas(
  session: SessionVerifiee,
  repasId: string,
  nouvelleDate?: string,
  nouveauSlot?: Creneau,
): Promise<RepasRemplace> {
  const { cible, plan, fete } = await chargerRepas(session, repasId);
  const verif = await chargerPourModifier(session, plan);
  const avant = versPlaces(plan);
  const jour = jourDuMenu(plan, nouvelleDate ? dateSansHeure(nouvelleDate) : cible.date);
  const dateVisee = dateDuMenu(plan, jour).getTime();
  if (fete.some((m) => m.date.getTime() === dateVisee && m.slot === (nouveauSlot ?? cible.slot))) {
    throw new ErreurApi(
      "REPASINCOMPATIBLE",
      "Ce créneau est celui du repas de fête : choisis-en un autre.",
    );
  }
  const apres = echangerRepas(avant, repasId, jour, nouveauSlot ?? cible.slot);
  const menu = verifierSemaine(apres, verif);
  await enregistrerSemaine(plan, avant, apres, [], menu.totalFcfa);
  return relire(session, plan);
}

/** Change les portions d'un repas (invités) ; un dîner en double garde son reste du lendemain. */
export async function changerPortions(
  session: SessionVerifiee,
  repasId: string,
  servings: number,
): Promise<RepasRemplace> {
  const { plan } = await chargerRepas(session, repasId);
  const verif = await chargerPourModifier(session, plan);
  const avant = versPlaces(plan);
  const apres = changerPortionsRepas(avant, repasId, servings);
  const menu = verifierSemaine(apres, verif);
  await enregistrerSemaine(plan, avant, apres, [], menu.totalFcfa);
  return relire(session, plan);
}

export type ReorganisationUrgence = RepasRemplace & {
  ancienneRecette: string;
  // Vrai si le dîner prévu ce soir a glissé au lendemain ; sinon il a été remplacé
  decale: boolean;
  message: string;
};

/**
 * Mode urgence (§11) : le plat rapide est servi ce soir et le dîner prévu glisse au lendemain,
 * comme tous les dîners suivants ; le dernier de la semaine sort du menu.
 * Si la semaine ne peut pas glisser (temps du soir, restes…), seul le dîner de ce soir est remplacé.
 */
export async function reorganiserUrgence(
  session: SessionVerifiee,
  recetteRapideId: string,
  // Le repas du moment (selon l'heure) ; par défaut, calculé maintenant
  creneau: MealSlot = creneauDuMoment(),
  // Nombre de personnes choisi par la famille ; par défaut, tout le foyer
  personnes?: number,
): Promise<ReorganisationUrgence> {
  if (creneau === "breakfast") return petitDejeunerUrgence(session, recetteRapideId, personnes);
  if (creneau === "lunch") return dejeunerUrgence(session, recetteRapideId, personnes);
  const actif = await menuActif(exigerFoyer(session));
  // Date du jour à Abidjan : les dates de repas sont des dates sans heure (minuit UTC)
  const aujourdhui = dateSansHeure(dateDuJour()).getTime();
  if (
    actif.meals.some(
      (m) => estPlatDeFete(m) && m.slot === "dinner" && m.date.getTime() === aujourdhui,
    )
  ) {
    throw new ErreurApi(
      "DONNEESINVALIDES",
      "Ce soir, c'est le repas de fête : il n'est pas remplacé.",
    );
  }
  const ceSoir = actif.meals.find(
    (m) =>
      !m.course && m.slot === "dinner" && m.status === "planned" && m.date.getTime() === aujourdhui,
  );
  if (!ceSoir) throw new ErreurApi("DONNEESINVALIDES", "Aucun dîner prévu ce soir à remplacer.");
  const ancienneRecette = ceSoir.recipe.title;

  const plan = versPlanAModifier(actif);
  // Une fête plus tard dans la semaine : les dîners (et les restes qui les suivent le midi) ne
  // glissent pas, pour ne jamais tomber sur elle ; seul ce soir est remplacé
  const feteApres = actif.meals.some((m) => estPlatDeFete(m) && m.date.getTime() > aujourdhui);
  const verif = await chargerPourModifier(session, plan);
  verifierPlatRapide(verif, recetteRapideId, "dinner");
  // Un plat faisable tout de suite prime sur la variété, même s'il est au menu un autre jour
  verif.repetitionsAcceptees.add(recetteRapideId);

  const avant = versPlaces(plan);
  const echange = await echangerAvecPrevu(session, plan, verif, {
    repasId: ceSoir.id,
    recetteId: recetteRapideId,
    personnes,
  });
  if (echange) return { ...echange, ancienneRecette };
  try {
    if (feteApres) throw new ErreurApi("REPASINCOMPATIBLE");
    const { repas: apres, retires } = decalerDiners(
      avant,
      jourDuMenu(plan, ceSoir.date),
      recetteRapideId,
      personnes ?? verif.parametres.personnes,
    );
    const menu = verifierSemaine(apres, verif);
    await enregistrerSemaine(plan, avant, apres, retires, menu.totalFcfa);
    // En général demain soir ; demain midi si ce dîner était cuisiné en double l'avant-dernier soir
    const moment = apres.find((r) => r.id === ceSoir.id)?.slot === "lunch" ? "midi" : "soir";
    return {
      ...(await relire(session, plan)),
      ancienneRecette,
      decale: true,
      message: `« ${ancienneRecette} » est décalé à demain ${moment}.${aussiPrevu(plan, apres, recetteRapideId)}`,
    };
  } catch (erreur) {
    if (!(erreur instanceof ErreurApi) || erreur.code !== "REPASINCOMPATIBLE") throw erreur;
    // La semaine ne peut pas glisser : on remplace seulement le dîner de ce soir
    return {
      ...(await remplacerEnUrgence(session, ceSoir.id, recetteRapideId, personnes)),
      ancienneRecette,
      decale: false,
      message: `« ${ancienneRecette} » ne peut pas être décalé à demain : il est remplacé ce soir.`,
    };
  }
}

/** Une semaine finie avant la semaine en cours : ses repas ne changent plus (l'écran le cache aussi). */
export function semaineTerminee(weekStart: Date, maintenant = new Date()): boolean {
  return weekStart.toISOString().slice(0, 10) < lundiCourant(maintenant);
}

/**
 * Menu validé de la semaine en cours à Abidjan, avec ses repas et leurs recettes. Jamais le plus
 * récent : un menu déjà validé pour la semaine prochaine ne doit pas recevoir l'urgence de ce soir.
 */
async function menuActif(householdId: string) {
  const actif = await prisma.mealPlan.findFirst({
    where: {
      householdId,
      status: "active",
      weekStart: new Date(`${lundiCourant()}T00:00:00Z`),
    },
    include: { meals: { include: { recipe: { select: { title: true } } } } },
  });
  if (!actif) {
    throw new ErreurApi(
      "DONNEESINVALIDES",
      "Aucun menu validé cette semaine. Demande d'abord un menu à Umi.",
    );
  }
  return actif;
}

/** Le plat rapide se mange à ce moment, convient au foyer et à son équipement. */
function verifierPlatRapide(
  verif: Awaited<ReturnType<typeof chargerPourModifier>>,
  recetteRapideId: string,
  creneau: MealSlot,
) {
  const rapide = verif.catalogue.find((r) => r.id === recetteRapideId);
  if (!rapide) throw new ErreurApi("INTROUVABLE");
  if (!creneauxSeul(rapide).includes(creneau)) {
    throw new ErreurApi(
      "REPASINCOMPATIBLE",
      `Ce plat ne se mange pas ${MOMENTS[creneau].ce} : choisis-en un autre.`,
    );
  }
  if (
    incompatibilites(ingredientsAFiltrer(rapide), verif.restrictions).length > 0 ||
    equipementManquant(rapide.tags, verif.equipement).length > 0
  ) {
    throw new ErreurApi("REPASINCOMPATIBLE");
  }
  return rapide;
}

/** Le plat rapide revient plus tard dans la semaine : la famille le sait et peut en changer. */
function aussiPrevu(plan: PlanAModifier, apres: RepasPlace[], recetteId: string): string {
  const servi = apres.find((r) => r.id === NOUVEAUREPAS);
  const autre = apres.find(
    (r) => r !== servi && r.recipeId === recetteId && servi !== undefined && r.jour > servi.jour,
  );
  if (!autre) return "";
  const date = dateDuMenu(plan, autre.jour).toISOString().slice(0, 10);
  return ` Ce plat est aussi prévu ${quandCuisiner(date, autre.slot)} : tu peux le changer dans le menu.`;
}

/**
 * Le plat rapide est déjà prévu plus tard dans la semaine : il échange sa place avec le repas du
 * moment, au lieu d'être servi deux fois. Renvoie null s'il n'est pas prévu, ou si l'échange
 * ne respecte pas les règles de la semaine.
 */
async function echangerAvecPrevu(
  session: SessionVerifiee,
  plan: PlanAModifier,
  verif: Verification,
  choix: { repasId: string; recetteId: string; personnes?: number },
): Promise<(RepasRemplace & { decale: boolean; message: string }) | null> {
  const avant = versPlaces(plan);
  const actuel = avant.find((r) => r.id === choix.repasId);
  const prevu = avant.find(
    (r) =>
      actuel !== undefined &&
      r.recipeId === choix.recetteId &&
      r.leftoverFromId === null &&
      r.jour > actuel.jour,
  );
  if (!actuel || !prevu) return null;
  try {
    const places = echangerRepas(avant, prevu.id, actuel.jour, actuel.slot);
    const apres =
      choix.personnes === undefined
        ? places
        : changerPortionsRepas(places, prevu.id, choix.personnes);
    const { totalFcfa } = verifierSemaine(apres, verif);
    await enregistrerSemaine(plan, avant, apres, [], totalFcfa);
    const titre = (id: string) => verif.catalogue.find((r) => r.id === id)?.title ?? "Ce plat";
    const date = dateDuMenu(plan, prevu.jour).toISOString().slice(0, 10);
    return {
      ...(await relire(session, plan)),
      decale: true,
      message: `« ${titre(choix.recetteId)} » était déjà au menu : « ${titre(actuel.recipeId)} » prend sa place ${quandCuisiner(date, prevu.slot)}.`,
    };
  } catch (erreur) {
    if (erreur instanceof ErreurApi && erreur.code === "REPASINCOMPATIBLE") return null;
    throw erreur;
  }
}

/** La semaine ne peut pas glisser : seul ce repas change, pour le nombre de personnes choisi. */
async function remplacerEnUrgence(
  session: SessionVerifiee,
  repasId: string,
  recetteId: string,
  personnes?: number,
): Promise<RepasRemplace> {
  const remplace = await remplacerRepas(session, repasId, recetteId, { repetitionAcceptee: true });
  return personnes === undefined ? remplace : changerPortions(session, repasId, personnes);
}

/** Urgence à midi : le plat rapide prend le déjeuner du jour et les déjeuners suivants glissent. */
async function dejeunerUrgence(
  session: SessionVerifiee,
  recetteRapideId: string,
  personnesChoisies?: number,
): Promise<ReorganisationUrgence> {
  const actif = await menuActif(exigerFoyer(session));
  const aujourdhui = dateSansHeure(dateDuJour()).getTime();
  const duJour = actif.meals.filter((m) => m.slot === "lunch" && m.date.getTime() === aujourdhui);
  if (duJour.some(estPlatDeFete)) {
    throw new ErreurApi(
      "DONNEESINVALIDES",
      "Ce midi, c'est le repas de fête : il n'est pas remplacé.",
    );
  }
  const ceMidi = duJour.find((m) => !m.course && m.status === "planned");
  if (!ceMidi) throw new ErreurApi("DONNEESINVALIDES", "Aucun déjeuner prévu ce midi à remplacer.");
  // Des restes déjà cuisinés : les remplacer, ce serait les jeter
  if (ceMidi.leftoverFromId) {
    throw new ErreurApi(
      "DONNEESINVALIDES",
      "Ce midi, ce sont les restes d'hier : ils sont déjà prêts, il suffit de les réchauffer.",
    );
  }
  const ancienneRecette = ceMidi.recipe.title;
  const plan = versPlanAModifier(actif);
  const verif = await chargerPourModifier(session, plan);
  verifierPlatRapide(verif, recetteRapideId, "lunch");
  verif.repetitionsAcceptees.add(recetteRapideId);

  const avant = versPlaces(plan);
  const echange = await echangerAvecPrevu(session, plan, verif, {
    repasId: ceMidi.id,
    recetteId: recetteRapideId,
    personnes: personnesChoisies,
  });
  if (echange) return { ...echange, ancienneRecette };
  try {
    const joursDeFete = actif.meals
      .filter((m) => estPlatDeFete(m) && m.slot === "lunch")
      .map((m) => jourDuMenu(plan, m.date));
    const { repas: apres, retires } = decalerDejeuners(
      avant,
      jourDuMenu(plan, ceMidi.date),
      recetteRapideId,
      personnesChoisies ?? verif.parametres.personnes,
      joursDeFete,
    );
    const menu = verifierSemaine(apres, verif);
    await enregistrerSemaine(plan, avant, apres, retires, menu.totalFcfa);
    const decaleA = apres.find((r) => r.id === ceMidi.id);
    return {
      ...(await relire(session, plan)),
      ancienneRecette,
      decale: Boolean(decaleA),
      message: decaleA
        ? `« ${ancienneRecette} » est décalé à un prochain midi.${aussiPrevu(plan, apres, recetteRapideId)}`
        : `« ${ancienneRecette} » sort du menu : ses ingrédients restent dans ton stock.`,
    };
  } catch (erreur) {
    if (!(erreur instanceof ErreurApi) || erreur.code !== "REPASINCOMPATIBLE") throw erreur;
    // La semaine ne peut pas glisser : on remplace seulement le déjeuner de ce midi
    return {
      ...(await remplacerEnUrgence(session, ceMidi.id, recetteRapideId, personnesChoisies)),
      ancienneRecette,
      decale: false,
      message: `« ${ancienneRecette} » ne peut pas être décalé : il est remplacé ce midi.`,
    };
  }
}

/**
 * Urgence le matin : le plat rapide prend le petit déjeuner de ce matin, ou s'y ajoute si le menu
 * n'en a pas, pour que « C'est cuisiné » retire bien ses ingrédients du stock.
 */
async function petitDejeunerUrgence(
  session: SessionVerifiee,
  recetteRapideId: string,
  personnesChoisies?: number,
): Promise<ReorganisationUrgence> {
  const actif = await menuActif(exigerFoyer(session));
  const aujourdhui = dateSansHeure(dateDuJour());
  const jour = Math.round((aujourdhui.getTime() - actif.weekStart.getTime()) / MSPARJOUR);
  if (jour < 0 || jour >= JOURSSEMAINE) {
    throw new ErreurApi("DONNEESINVALIDES", "Le menu actif ne couvre pas aujourd'hui.");
  }
  const plan = versPlanAModifier(actif);
  const verif = await chargerPourModifier(session, plan);
  const rapide = verifierPlatRapide(verif, recetteRapideId, "breakfast");

  const existant = actif.meals.find(
    (m) => m.slot === "breakfast" && m.date.getTime() === aujourdhui.getTime(),
  );
  if (existant && existant.status !== "planned") {
    throw new ErreurApi("DONNEESINVALIDES", "Le petit déjeuner de ce matin est déjà cuisiné.");
  }
  const personnes = personnesChoisies ?? verif.parametres.personnes;
  if (existant) {
    await prisma.plannedMeal.update({
      where: { id: existant.id },
      data: { recipeId: rapide.id, servings: personnes },
    });
  } else {
    await prisma.plannedMeal.create({
      data: {
        mealPlanId: actif.id,
        recipeId: rapide.id,
        date: aujourdhui,
        slot: "breakfast",
        servings: personnes,
      },
    });
  }
  // Le coût du menu suit : l'ancien petit déjeuner est remplacé par le plat rapide
  const couts = new Map(verif.candidates.map((c) => [c.id, c.coutParPortionFcfa]));
  const ancienFcfa = existant ? (couts.get(existant.recipeId) ?? 0) * existant.servings : 0;
  await prisma.mealPlan.update({
    where: { id: actif.id },
    data: {
      estimatedCostFcfa: Math.max(
        0,
        actif.estimatedCostFcfa - ancienFcfa + (couts.get(rapide.id) ?? 0) * personnes,
      ),
    },
  });
  return {
    ...(await relire(session, plan)),
    ancienneRecette: existant?.recipe.title ?? "",
    decale: false,
    message: `${rapide.title} ce matin. Appuie sur « C'est cuisiné » une fois prêt.`,
  };
}

/**
 * Repas que le mode urgence remplacera : celui du moment (selon l'heure), sauf à midi quand
 * aucun déjeuner n'est prévu aujourd'hui (déjà cuisiné ou absent) : c'est alors le dîner.
 * L'écran propose les plats de ce repas-là, et l'envoie avec le choix de la famille.
 */
export async function creneauUrgence(
  session: SessionVerifiee,
  maintenant = new Date(),
): Promise<MealSlot> {
  const moment = creneauDuMoment(maintenant);
  if (moment !== "lunch" || !session.householdId) return moment;
  const aujourdhui = dateSansHeure(dateDuJour(maintenant));
  const midi = await prisma.plannedMeal.findFirst({
    where: {
      slot: "lunch",
      date: aujourdhui,
      status: "planned",
      // Une salade gardée à côté ne compte pas comme le déjeuner
      OR: [{ course: null }, { course: { not: COURSEACOTE } }],
      mealPlan: { householdId: session.householdId, status: "active" },
    },
    select: { id: true },
  });
  return midi ? "lunch" : "dinner";
}
