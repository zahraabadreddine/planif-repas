import Link from "next/link";
import { HandNote } from "@/components/main-levee";
import { prisma } from "@/lib/db";
import type { SessionVerifiee } from "@/lib/auth/garde";
import { estimerCourses } from "@/lib/courses/generation";
import { lireMenuDeLaSemaine, type MenuEnregistre } from "@/lib/planificateur/generation";
import {
  dateValide,
  lundiCourant,
  lundiDe,
  lundiEnToutesLettres,
} from "@/lib/planificateur/semaines";
import { sessionDeLaPage } from "../foyer/commun";
import { lirePetitDejeuner } from "@/lib/foyer/petit-dejeuner";
import { BoutonGenererMenu } from "./bouton-generer-menu";
import { ChoixPetitDejeunerFoyer } from "./choix-petit-dejeuner";
import { MenuInteractif } from "./menu-interactif";
import { NavigationSemaines } from "./navigation-semaines";

// Page menu (EF-06) : le calendrier se parcourt semaine par semaine (/menu?semaine=AAAA-MM-JJ).
// Le foyer vient toujours de la session : la date choisie ne donne accès qu'aux menus du foyer.

/** Total de la liste d'un menu validé ; pour un brouillon, ce que ses courses coûteront. */
async function coutDesCourses(session: SessionVerifiee, menu: MenuEnregistre): Promise<number> {
  if (menu.status === "draft") return estimerCourses(session, menu.id);
  const liste = await prisma.shoppingList.findFirst({
    where: { mealPlanId: menu.id, householdId: session.householdId! },
    select: { estimatedTotalFcfa: true },
  });
  return liste?.estimatedTotalFcfa ?? menu.estimatedCostFcfa;
}

type Props = { searchParams: Promise<{ semaine?: string | string[] }> };

/** La semaine demandée, ramenée à son lundi ; la semaine en cours si la date n'est pas valide. */
function semaineDemandee(valeur: string | string[] | undefined, lundiDuJour: string): string {
  const texte = Array.isArray(valeur) ? valeur[0] : valeur;
  return texte && dateValide(texte) ? lundiDe(texte) : lundiDuJour;
}

export default async function MenuPage({ searchParams }: Props) {
  const session = await sessionDeLaPage();
  const lundiDuJour = lundiCourant();
  const lundi = semaineDemandee((await searchParams).semaine, lundiDuJour);
  const passee = lundi < lundiDuJour;
  const [menu, petitDejeuner] = await Promise.all([
    lireMenuDeLaSemaine(session, lundi),
    lirePetitDejeuner(session),
  ]);
  const peutEcrire = session.acces !== "view";
  // Avant de préparer un menu, ou tant que la famille n'a pas répondu
  const question =
    peutEcrire && Boolean(session.householdId) && !passee && (!menu || !petitDejeuner);
  const navigation = (
    <>
      <NavigationSemaines lundi={lundi} lundiDuJour={lundiDuJour} />
      {question && <ChoixPetitDejeunerFoyer actuel={petitDejeuner} />}
    </>
  );

  if (!menu) {
    const demande = `Prépare-moi le menu de la semaine du ${lundiEnToutesLettres(lundi)}.`;
    return (
      <>
        <h1 className="retro text-[30px] leading-[1.3]">La semaine</h1>
        {navigation}
        <div className="paper-shadow mt-4 bg-[#FFFDF7] px-[18px] py-5 text-center">
          <p className="font-hand text-[23px] font-bold leading-tight text-puce">
            {passee ? "Pas de menu cette semaine-là" : "Pas encore de menu pour cette semaine"}
          </p>
          {!passee && peutEcrire && !session.householdId && (
            <Link
              href="/foyer"
              className="press mt-4 inline-flex h-12 items-center rounded-[14px_18px_16px_12px] bg-palme px-5 text-sm font-extrabold text-creme"
            >
              Décris d&apos;abord ton foyer
            </Link>
          )}
          {!passee && peutEcrire && session.householdId && (
            <>
              <BoutonGenererMenu lundi={lundi} />
              <HandNote className="mt-3 text-xl text-cacao" tilt={-2}>
                une envie précise ?
              </HandNote>
              <Link
                href={`/chat?message=${encodeURIComponent(demande)}`}
                className="press mt-1 inline-flex h-11 items-center px-3 text-sm font-extrabold text-palme underline underline-offset-4"
              >
                Demander à Umi
              </Link>
            </>
          )}
        </div>
      </>
    );
  }

  const [foyer, coursesFcfa] = await Promise.all([
    prisma.household.findUnique({
      where: { id: session.householdId! },
      select: { weeklyBudgetFcfa: true },
    }),
    coutDesCourses(session, menu),
  ]);

  return (
    <MenuInteractif
      // Une autre semaine repart de son premier jour
      key={menu.id}
      menu={menu}
      weeklyBudgetFcfa={foyer?.weeklyBudgetFcfa ?? 0}
      coursesFcfa={coursesFcfa}
      // Une semaine passée est un souvenir : on ne change plus ses repas
      peutModifier={peutEcrire && !passee}
      peutCuisiner={peutEcrire}
      passee={passee}
      navigation={navigation}
    />
  );
}
