import type { LigneRecette } from "@/lib/catalogue/recettes";
import { meilleurPrix } from "@/lib/catalogue/cout";
import { besoinsDuMenu, deduireStock, type StockPourListe } from "@/lib/courses/liste";
import { unitesAAcheter } from "@/lib/courses/unites";
import {
  composerMenu,
  type Candidat,
  type MenuCompose,
  type ParametresComposition,
  type ResultatComposition,
} from "./composition";

// Coût réel des courses d'un menu. Au marché on achète un sachet entier, pas 60 g de sel :
// le menu doit tenir dans le budget avec ce que la famille paiera vraiment (règle 3).

type RepasDuPanier = { recetteId: string; portions: number; resteDe?: number | null };

/** Ce que coûteront les courses de ces repas, stock déduit, comme sur la liste de courses. */
export type CoutPanier = (repas: RepasDuPanier[]) => number;

export function creerCoutPanier(
  recettes: LigneRecette[],
  stock: StockPourListe[],
  maintenant: Date,
): CoutPanier {
  const parId = new Map(recettes.map((r) => [r.id, r]));
  const achats = new Map<string, { label: string; grams: number; prixFcfa: number }>();
  for (const { ingredient, unit } of recettes.flatMap((r) => r.ingredients)) {
    if (achats.has(ingredient.id)) continue;
    const unites = [...(ingredient.units ?? [])].sort(
      (a, b) => a.gramsEquivalent - b.gramsEquivalent,
    );
    // Même choix que la liste de courses : unité par défaut, sinon la plus petite de l'ingrédient
    const unite = ingredient.defaultUnit ?? unites[0] ?? unit;
    const prix = meilleurPrix(
      (ingredient.prices ?? []).map((p) => ({
        priceFcfa: p.priceFcfa,
        grams: p.unit.gramsEquivalent,
        source: p.source,
        observedAt: p.observedAt,
        placeType: p.placeType,
      })),
      maintenant,
    );
    achats.set(ingredient.id, {
      label: unite.label,
      grams: unite.gramsEquivalent,
      prixFcfa: prix ? (unite.gramsEquivalent / 1000) * prix.fcfaParKg : 0,
    });
  }

  return (repas) => {
    const cuisines = repas
      .filter((r) => r.resteDe === undefined || r.resteDe === null)
      .flatMap((r) => {
        const recette = parId.get(r.recetteId);
        if (!recette) return [];
        const ingredients = recette.ingredients.map((l) => ({
          ingredientId: l.ingredient.id,
          grams: l.quantity * l.unit.gramsEquivalent,
          optional: l.optional,
        }));
        return [{ servings: r.portions, recette: { servings: recette.servings, ingredients } }];
      });
    let total = 0;
    for (const [id, grams] of deduireStock(besoinsDuMenu(cuisines), stock)) {
      const achat = achats.get(id);
      if (achat) total += Math.round(unitesAAcheter(grams, achat) * achat.prixFcfa);
    }
    return total;
  };
}

/** Recettes écartées au plus avant de garder le menu le moins cher trouvé. */
const ESSAISMAX = 60;

export type MenuDansLeBudget =
  | { ok: true; menu: MenuCompose; coursesFcfa: number }
  | Extract<ResultatComposition, { ok: false }>;

type Essai = {
  candidats: Candidat[];
  parametres: ParametresComposition;
  budgetCoursesFcfa: number;
  coutPanier: CoutPanier;
  autresRepas: RepasDuPanier[];
};

/** Compose, puis écarte la recette qui alourdit le plus les courses, jusqu'à tenir dans le budget. */
function alleger(essai: Essai): MenuDansLeBudget {
  const { candidats, parametres, budgetCoursesFcfa, coutPanier, autresRepas } = essai;
  const ecartees = new Set<string>();
  let meilleur: Extract<MenuDansLeBudget, { ok: true }> | null = null;

  for (let tour = 0; tour < ESSAISMAX; tour++) {
    const resultat = composerMenu(
      candidats.filter((c) => !ecartees.has(c.id)),
      parametres,
    );
    if (!resultat.ok) return meilleur ?? resultat;
    const { menu } = resultat;
    const coursesFcfa = coutPanier([...menu.repas, ...autresRepas]);
    if (!meilleur || coursesFcfa < meilleur.coursesFcfa) meilleur = { ok: true, menu, coursesFcfa };
    if (coursesFcfa <= budgetCoursesFcfa) break;

    // Ce que chaque plat ajoute aux courses, par portion servie
    const poids = menu.repas
      .filter((r) => r.resteDe === null)
      .map((repas) => {
        const sans = menu.repas.filter((r) => r.recetteId !== repas.recetteId);
        const ajoutFcfa = coursesFcfa - coutPanier([...sans, ...autresRepas]);
        return { id: repas.recetteId, fcfa: ajoutFcfa / repas.portions };
      });
    if (poids.length === 0) break;
    ecartees.add(poids.reduce((a, b) => (b.fcfa > a.fcfa ? b : a)).id);
  }
  return meilleur ?? { ok: false, code: "BUDGETINSUFFISANT" };
}

/** Sans menu dans le budget, un menu à peine plus cher mais plus varié est préféré. */
const ECARTTOLERE = 1.1;
/** En mode économique, une recette servie récemment doit être nettement moins chère pour revenir. */
const PENALITERECENTE = 1.6;

type Options = {
  budgetCoursesFcfa: number;
  coutPanier: CoutPanier;
  // Petits déjeuners déjà choisis
  autresRepas?: RepasDuPanier[];
  // Recettes servies ces dernières semaines
  recentes?: ReadonlySet<string>;
};

/**
 * Menu des meilleures recettes dont les courses tiennent dans le budget. Sinon, on repart des
 * recettes les moins chères, en évitant d'abord celles des dernières semaines. Si rien n'y arrive
 * (placard vide, petit budget), un des menus les moins chers est gardé : à l'appelant de le dire.
 */
export function composerDansLeBudget(
  candidats: Candidat[],
  parametres: ParametresComposition,
  { budgetCoursesFcfa, coutPanier, autresRepas = [], recentes = new Set() }: Options,
): MenuDansLeBudget {
  // Coût d'un plat acheté seul, en paquets entiers : il départage mieux que le coût par portion
  const seul = new Map(
    candidats.map((c) => [
      c.id,
      coutPanier([{ recetteId: c.id, portions: 2 * parametres.personnes }]),
    ]),
  );
  const trier = (cout: (c: Candidat) => number, penalite: number) => {
    const valeur = (c: Candidat) => cout(c) * (recentes.has(c.id) ? penalite : 1);
    return [...candidats].sort((a, b) => valeur(a) - valeur(b));
  };
  const parCourses = (c: Candidat) => seul.get(c.id) ?? 0;
  const parPortion = (c: Candidat) => c.coutParPortionFcfa;
  const ordres = [
    () => candidats,
    () => trier(parCourses, PENALITERECENTE),
    () => trier(parPortion, PENALITERECENTE),
    () => trier(parCourses, 1),
    () => trier(parPortion, 1),
  ];

  const trouves: Extract<MenuDansLeBudget, { ok: true }>[] = [];
  let echec: MenuDansLeBudget = { ok: false, code: "BUDGETINSUFFISANT" };
  for (const ordre of ordres) {
    const resultat = alleger({
      candidats: ordre(),
      parametres,
      budgetCoursesFcfa,
      coutPanier,
      autresRepas,
    });
    if (!resultat.ok) {
      echec = resultat;
      continue;
    }
    if (resultat.coursesFcfa <= budgetCoursesFcfa) return resultat;
    trouves.push(resultat);
  }
  const minimum = Math.min(...trouves.map((t) => t.coursesFcfa));
  return trouves.find((t) => t.coursesFcfa <= minimum * ECARTTOLERE) ?? echec;
}
