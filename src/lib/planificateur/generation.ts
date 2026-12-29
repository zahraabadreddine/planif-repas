import type { MealSlot, MealStatus, PlanStatus } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import type { SessionVerifiee } from "@/lib/auth/garde";
import { ErreurApi } from "@/lib/erreurs";
import {
  avecIngredients,
  chargerRecettes,
  lignesPourCout,
  type LigneRecette,
} from "@/lib/catalogue/recettes";
import { coutRecette } from "@/lib/catalogue/cout";
import { genererListe, type ListeEnregistree } from "@/lib/courses/generation";
import { fcfa } from "@/lib/format";
import { listerMembres } from "@/lib/foyer/membres";
import { lirePetitDejeuner } from "@/lib/foyer/petit-dejeuner";
import type { Note } from "@/lib/validation/note";
import { creneauxSeul } from "./accompagnement";
import { JOURSSEMAINE, type ParametresComposition } from "./composition";
import { debutDeSemaine } from "./debut";
import { composerDansLeBudget, creerCoutPanier, type MenuDansLeBudget } from "./panier";
import { composerPetitsDejeuners, goutDe, type PetitsDejeuners } from "./petit-dejeuner";
import { equipementManquant, incompatibilites, restrictionsDuFoyer } from "./filtres";
import { classer, ingredientPrincipal, JOURSVARIETE, type RecetteANoter } from "./score";
import { creneauxDepuis, verifierMenu, type RecetteAVerifier } from "./verification";
import { lundiCourant, menuCourant, menuDeLaSemaine } from "./semaines";

// Menu de la semaine (EF-06) : filtres durs, notation, composition, vérification, puis brouillon.
// Le foyer vient toujours de la session (règle 4) ; tous les calculs sont faits ici (règle 3).

export type RepasEnregistre = {
  id: string;
  date: string;
  slot: MealSlot;
  servings: number;
  status: MealStatus;
  leftoverFromId: string | null;
  // Plat d'un repas de fête (entrée, plat, accompagnement, dessert), « à côté » pour une entrée
  // gardée avec un repas ordinaire, sinon null
  course: string | null;
  recipe: { id: string; title: string; minutes: number; coutFcfa: number };
};

export type MenuEnregistre = {
  id: string;
  weekStart: string;
  status: PlanStatus;
  estimatedCostFcfa: number;
  generationNotes: string | null;
  meals: RepasEnregistre[];
};

const listeDeTextes = z.array(z.string()).catch([]);

export const avecRepas = {
  meals: {
    include: {
      recipe: { select: { id: true, title: true, prepMinutes: true, cookMinutes: true } },
    },
    orderBy: [{ date: "asc" as const }, { slot: "asc" as const }],
  },
};

export type LigneMenu = {
  id: string;
  weekStart: Date;
  status: PlanStatus;
  estimatedCostFcfa: number;
  generationNotes: string | null;
  meals: {
    id: string;
    date: Date;
    slot: MealSlot;
    servings: number;
    status: MealStatus;
    leftoverFromId: string | null;
    course?: string | null;
    recipe: { id: string; title: string; prepMinutes: number; cookMinutes: number };
  }[];
};

const jourIso = (date: Date) => date.toISOString().slice(0, 10);

export function versMenu(menu: LigneMenu): MenuEnregistre {
  return {
    id: menu.id,
    weekStart: jourIso(menu.weekStart),
    status: menu.status,
    estimatedCostFcfa: menu.estimatedCostFcfa,
    generationNotes: menu.generationNotes,
    meals: menu.meals.map((repas) => ({
      id: repas.id,
      date: jourIso(repas.date),
      slot: repas.slot,
      servings: repas.servings,
      status: repas.status,
      leftoverFromId: repas.leftoverFromId,
      course: repas.course ?? null,
      recipe: {
        id: repas.recipe.id,
        title: repas.recipe.title,
        minutes: repas.recipe.prepMinutes + repas.recipe.cookMinutes,
        coutFcfa: 0,
      },
    })),
  };
}

export function exigerFoyer(session: SessionVerifiee): string {
  if (!session.householdId) throw new ErreurApi("FOYERMANQUANT");
  return session.householdId;
}

function decaler(date: Date, jours: number): Date {
  const decalee = new Date(date);
  decalee.setUTCDate(decalee.getUTCDate() + jours);
  return decalee;
}

export const ingredientsAFiltrer = (recette: LigneRecette) =>
  recette.ingredients.map((l) => l.ingredient);

/**
 * Une recette du catalogue, sous les formes attendues par la notation et la vérification.
 * Une entrée ou un dessert ne fait pas un repas : ses créneaux de midi et du soir sont retirés,
 * sauf si elle est déjà au menu (un ancien menu doit rester modifiable).
 */
export function versCandidate(
  recette: LigneRecette,
  maintenant: Date,
  dejaAuMenu = false,
): RecetteAVerifier & RecetteANoter {
  const sansPrincipal = {
    id: recette.id,
    cuisine: recette.cuisine,
    mealTypes: dejaAuMenu ? recette.mealTypes : creneauxSeul(recette),
    minutes: recette.prepMinutes + recette.cookMinutes,
    coutParPortionFcfa: coutRecette(lignesPourCout(recette), recette.servings, maintenant)
      .parPersonneFcfa,
    ingredients: recette.ingredients.map((ligne) => ({
      ...ligne.ingredient,
      grams: ligne.quantity * ligne.unit.gramsEquivalent,
      optional: ligne.optional,
    })),
  };
  return { ...sansPrincipal, principal: ingredientPrincipal(sansPrincipal) };
}

/** Nombre de jours entre la dernière fois où chaque recette a été servie et le début de la semaine. */
function joursDepuis(recents: { recipeId: string; date: Date }[], weekStart: Date) {
  const jours = new Map<string, number>();
  for (const { recipeId, date } of recents) {
    const ecart = Math.round((weekStart.getTime() - date.getTime()) / (24 * 60 * 60 * 1000));
    jours.set(recipeId, Math.min(ecart, jours.get(recipeId) ?? Infinity));
  }
  return jours;
}

export async function chargerContexte(householdId: string, weekStart: Date) {
  const [foyer, stock, recents, notes] = await Promise.all([
    prisma.household.findUnique({ where: { id: householdId } }),
    prisma.stockItem.findMany({ where: { householdId, status: "useSoon" } }),
    prisma.plannedMeal.findMany({
      where: {
        mealPlan: { householdId },
        date: { gte: decaler(weekStart, -JOURSVARIETE), lt: weekStart },
      },
      select: { recipeId: true, date: true },
    }),
    prisma.dishRating.findMany({ where: { householdId } }),
  ]);
  if (!foyer) throw new ErreurApi("FOYERMANQUANT");
  return {
    budgetFcfa: foyer.weeklyBudgetFcfa,
    equipement: listeDeTextes.parse(foyer.equipment),
    cuisinesPreferees: listeDeTextes.parse(foyer.cuisinesPreferred),
    aConsommerVite: new Set(stock.map((s) => s.ingredientId)),
    servieRecemment: joursDepuis(recents, weekStart),
    notes: new Map(
      notes
        .filter((n) => n.rating >= 1 && n.rating <= 3)
        .map((n) => [n.recipeId, n.rating as Note]),
    ),
  };
}

/** Noms des ingrédients principaux répétés, dans l'ordre et sans doublon (la note est lue par la famille). */
export function nomsIngredients(
  ids: string[],
  recettes: { ingredients: { id: string; name: string }[] }[],
): string[] {
  const noms = new Map(recettes.flatMap((r) => r.ingredients.map((i) => [i.id, i.name] as const)));
  return [...new Set(ids.map((id) => (noms.get(id) ?? "un ingrédient").toLowerCase()))];
}

const IDENTIFIANT = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/** Remplace les identifiants d'une ancienne note par les noms des ingrédients (« poulet »). */
export function noteAvecNoms(note: string, noms: Map<string, string>): string {
  return note.replace(IDENTIFIANT, (id) =>
    (noms.get(id.toLowerCase()) ?? "un ingrédient").toLowerCase(),
  );
}

/** Les menus créés avant la correction gardent des identifiants dans leur note : on les traduit à la lecture. */
async function noteLisible(note: string | null): Promise<string | null> {
  const ids = note?.match(IDENTIFIANT);
  if (!note || !ids) return note;
  const ingredients = await prisma.ingredient.findMany({
    where: { id: { in: [...new Set(ids.map((id) => id.toLowerCase()))] } },
    select: { id: true, name: true },
  });
  return noteAvecNoms(note, new Map(ingredients.map((i) => [i.id, i.name])));
}

const PASDEPETITDEJEUNER = {
  recettes: "Pas de petit déjeuner cette semaine : aucune recette du matin ne convient au foyer.",
  budget:
    "Pas de petit déjeuner cette semaine : le budget couvre seulement les midis et les soirs.",
};

/** Génère le brouillon du menu de la semaine ; un brouillon existant pour cette semaine est remplacé. */
export async function genererMenu(
  session: SessionVerifiee,
  weekStart: Date,
): Promise<MenuEnregistre> {
  const householdId = exigerFoyer(session);
  const [recettes, membres, contexte, choixMatin, stock] = await Promise.all([
    chargerRecettes(),
    listerMembres(session),
    chargerContexte(householdId, weekStart),
    lirePetitDejeuner(session),
    prisma.stockItem.findMany({
      where: { householdId, status: { in: ["ok", "useSoon"] } },
      include: { unit: true },
    }),
  ]);
  const { debut, premierMatin } = debutDeSemaine(weekStart);
  const restrictions = restrictionsDuFoyer(membres);
  const parametres: ParametresComposition = {
    personnes: Math.max(1, membres.length),
    weekStart,
    budgetFcfa: contexte.budgetFcfa,
    debut,
  };

  // Filtres durs (règle 2) : faits par le code avant toute notation
  const maintenant = new Date();
  const candidates = recettes
    .filter(
      (r) =>
        incompatibilites(ingredientsAFiltrer(r), restrictions).length === 0 &&
        equipementManquant(r.tags, contexte.equipement).length === 0,
    )
    .map((r) => versCandidate(r, maintenant));

  const classees = classer(candidates, {
    budgetParPortionFcfa: Math.round(parametres.budgetFcfa / (parametres.personnes * 14)),
    mois: weekStart.getUTCMonth() + 1,
    aConsommerVite: contexte.aConsommerVite,
    servieRecemment: contexte.servieRecemment,
    notes: contexte.notes,
    cuisinesPreferees: contexte.cuisinesPreferees,
  });

  // Petits déjeuners : leur coût le plus bas est réservé avant de composer les midis et les soirs.
  // Si le budget ne suffit pas pour tout, les midis et les soirs passent d'abord.
  const tags = new Map(recettes.map((r) => [r.id, r.tags]));
  const duMatin = classees.map((c) => ({ ...c, gout: goutDe(tags.get(c.id) ?? []) }));
  const optionsMatin =
    choixMatin && choixMatin !== "non" && premierMatin < JOURSSEMAINE
      ? { personnes: parametres.personnes, weekStart, choix: choixMatin, premierJour: premierMatin }
      : null;
  const matinsEconomiques =
    optionsMatin && composerPetitsDejeuners(duMatin, { ...optionsMatin, economique: true });
  const notes: string[] = [];
  if (optionsMatin && !matinsEconomiques) notes.push(PASDEPETITDEJEUNER.recettes);

  const coutPanier = creerCoutPanier(
    recettes,
    stock.map((s) => ({
      ingredientId: s.ingredientId,
      grams: s.quantity * s.unit.gramsEquivalent,
    })),
    maintenant,
  );
  const repasDuMatin = (choisis: PetitsDejeuners | null) =>
    (choisis?.repas ?? []).map((m) => ({
      recetteId: m.recetteId,
      portions: parametres.personnes,
    }));
  const composer = (choisis: PetitsDejeuners | null) =>
    composerDansLeBudget(
      classees,
      { ...parametres, budgetFcfa: parametres.budgetFcfa - (choisis?.totalFcfa ?? 0) },
      {
        budgetCoursesFcfa: parametres.budgetFcfa,
        coutPanier,
        autresRepas: repasDuMatin(choisis),
        recentes: new Set(
          [...contexte.servieRecemment].filter(([, jours]) => jours <= 21).map(([id]) => id),
        ),
      },
    );
  const depasse = (r: MenuDansLeBudget) => !r.ok || r.coursesFcfa > parametres.budgetFcfa;

  let matins: PetitsDejeuners | null = matinsEconomiques;
  let resultat = composer(matins);
  if (matins && depasse(resultat)) {
    const sansMatins = composer(null);
    if (sansMatins.ok) {
      matins = null;
      resultat = sansMatins;
      notes.push(PASDEPETITDEJEUNER.budget);
    }
  }
  if (!resultat.ok) throw new ErreurApi(resultat.code);
  const { menu } = resultat;
  if (matins && optionsMatin) {
    // Plus varié si le budget qui reste le permet
    const varies = composerPetitsDejeuners(duMatin, {
      ...optionsMatin,
      dejaServies: new Set(menu.repas.map((r) => r.recetteId)),
    });
    if (
      varies &&
      menu.totalFcfa + varies.totalFcfa <= parametres.budgetFcfa &&
      coutPanier([...menu.repas, ...repasDuMatin(varies)]) <= parametres.budgetFcfa
    ) {
      matins = varies;
    }
    if (matins.autreGout) {
      notes.push("Certains matins ne sont pas du goût choisi, faute de recettes adaptées.");
    }
  }
  if (menu.principauxRepetes.length > 0) {
    const noms = nomsIngredients(
      menu.principauxRepetes,
      recettes.map((r) => ({ ingredients: r.ingredients.map((l) => l.ingredient) })),
    );
    notes.push(`Servi deux fois faute d'assez de recettes : ${noms.join(", ")}.`);
  }
  const coursesFcfa = coutPanier([...menu.repas, ...repasDuMatin(matins)]);
  if (coursesFcfa > parametres.budgetFcfa) {
    notes.push(
      `Les courses coûteront environ ${fcfa(coursesFcfa)}, plus que ton budget : il faut acheter des paquets entiers (huile, sel, riz…). Ce qui reste servira les semaines suivantes.`,
    );
  }
  // Ne devrait jamais arriver : la composition respecte déjà ces règles
  const creneauxAttendus = creneauxDepuis(debut);
  if (verifierMenu(menu, candidates, restrictions, parametres, { creneauxAttendus }).length > 0) {
    throw new ErreurApi("ERREURSERVEUR");
  }

  const id = await prisma.$transaction(async (tx) => {
    await tx.mealPlan.deleteMany({ where: { householdId, weekStart, status: "draft" } });
    const plan = await tx.mealPlan.create({
      data: {
        householdId,
        weekStart,
        estimatedCostFcfa: menu.totalFcfa + (matins?.totalFcfa ?? 0),
        generationNotes: notes.length > 0 ? notes.join(" ") : null,
      },
    });
    // Un repas de restes pointe vers le dîner d'origine, créé avant lui
    const ids: string[] = [];
    for (const repas of menu.repas) {
      const cree = await tx.plannedMeal.create({
        data: {
          mealPlanId: plan.id,
          recipeId: repas.recetteId,
          date: decaler(weekStart, repas.jour),
          slot: repas.slot,
          servings: repas.portions,
          leftoverFromId: repas.resteDe === null ? null : ids[repas.resteDe],
        },
      });
      ids.push(cree.id);
    }
    for (const matin of matins?.repas ?? []) {
      await tx.plannedMeal.create({
        data: {
          mealPlanId: plan.id,
          recipeId: matin.recetteId,
          date: decaler(weekStart, matin.jour),
          slot: "breakfast",
          servings: parametres.personnes,
        },
      });
    }
    return plan.id;
  });

  const enregistre = await prisma.mealPlan.findFirst({
    where: { id, householdId },
    include: avecRepas,
  });
  if (!enregistre) throw new ErreurApi("ERREURSERVEUR");
  return versMenu(enregistre);
}

async function enrichirAvecCout(menu: MenuEnregistre): Promise<MenuEnregistre> {
  const ids = [...new Set(menu.meals.map((m) => m.recipe.id))];
  if (ids.length === 0) return menu;
  const recettes = await prisma.recipe.findMany({
    where: { id: { in: ids } },
    include: avecIngredients,
  });
  const parId = new Map(recettes.map((r) => [r.id, r]));
  const maintenant = new Date();
  return {
    ...menu,
    meals: menu.meals.map((repas) => {
      const recette = parId.get(repas.recipe.id);
      const coutFcfa = recette
        ? coutRecette(lignesPourCout(recette as LigneRecette), recette.servings, maintenant)
            .totalFcfa
        : 0;
      return { ...repas, recipe: { ...repas.recipe, coutFcfa } };
    }),
  };
}

/** Menu actif du foyer, sinon le dernier brouillon, sinon null. */
/** Les menus validés et brouillons du foyer de la session, sans leurs repas. */
async function candidatsDuFoyer(householdId: string, weekStart?: string) {
  const menus = await prisma.mealPlan.findMany({
    where: {
      householdId,
      status: { in: ["active", "draft"] },
      ...(weekStart ? { weekStart: new Date(`${weekStart}T00:00:00Z`) } : {}),
    },
    select: { id: true, weekStart: true, status: true, createdAt: true },
  });
  return menus.map((m) => ({ ...m, weekStart: jourIso(m.weekStart) }));
}

/** Un menu du foyer avec ses repas, leur coût et une note lisible. */
async function chargerMenu(householdId: string, id: string): Promise<MenuEnregistre | null> {
  const menu = await prisma.mealPlan.findFirst({ where: { id, householdId }, include: avecRepas });
  if (!menu) return null;
  const lu = await enrichirAvecCout(versMenu(menu));
  return { ...lu, generationNotes: await noteLisible(lu.generationNotes) };
}

/**
 * Le menu courant (accueil, Umi, « C'est cuisiné ») : celui de la semaine en cours à Abidjan,
 * sinon le prochain à venir. Un menu préparé pour la semaine prochaine ne cache plus celle-ci.
 */
export async function lireMenuCourant(session: SessionVerifiee): Promise<MenuEnregistre | null> {
  if (!session.householdId) return null;
  const choisi = menuCourant(await candidatsDuFoyer(session.householdId), lundiCourant());
  return choisi ? chargerMenu(session.householdId, choisi.id) : null;
}

/** Le menu d'une semaine (le lundi AAAA-MM-JJ) : validé s'il existe, sinon le brouillon le plus récent. */
export async function lireMenuDeLaSemaine(
  session: SessionVerifiee,
  lundi: string,
): Promise<MenuEnregistre | null> {
  if (!session.householdId) return null;
  const choisi = menuDeLaSemaine(await candidatsDuFoyer(session.householdId, lundi), lundi);
  return choisi ? chargerMenu(session.householdId, choisi.id) : null;
}

/** Valide un menu : il devient le seul actif du foyer et sa liste de courses est calculée. */
export async function activerMenu(
  session: SessionVerifiee,
  id: string,
): Promise<{ menu: MenuEnregistre; liste: ListeEnregistree }> {
  const householdId = exigerFoyer(session);
  const [plan, membres] = await Promise.all([
    prisma.mealPlan.findFirst({
      where: { id, householdId },
      include: {
        meals: {
          include: { recipe: { include: { ingredients: { include: { ingredient: true } } } } },
        },
      },
    }),
    listerMembres(session),
  ]);
  if (!plan) throw new ErreurApi("INTROUVABLE");

  // Les membres ont pu changer depuis la génération : on revérifie avant d'appliquer (règle 1)
  const restrictions = restrictionsDuFoyer(membres);
  const incompatible = plan.meals.some(
    (repas) =>
      incompatibilites(
        repas.recipe.ingredients.map((l) => l.ingredient),
        restrictions,
      ).length > 0,
  );
  if (incompatible) throw new ErreurApi("MENUINCOMPATIBLE");

  await prisma.$transaction([
    prisma.mealPlan.updateMany({
      where: { householdId, status: "active", weekStart: plan.weekStart, id: { not: plan.id } },
      data: { status: "archived" },
    }),
    prisma.mealPlan.update({ where: { id: plan.id }, data: { status: "active" } }),
  ]);
  const liste = await genererListe(session, plan.id);
  const actif = await prisma.mealPlan.findFirst({
    where: { id: plan.id, householdId },
    include: avecRepas,
  });
  if (!actif) throw new ErreurApi("ERREURSERVEUR");
  return { menu: versMenu(actif), liste };
}
