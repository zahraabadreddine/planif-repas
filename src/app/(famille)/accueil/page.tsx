import Link from "next/link";
import {
  ArrowRight,
  CalendarIcon,
  CartIcon,
  ChartIcon,
  FridgeIcon,
  TruckIcon,
  UserIcon,
} from "@/components/icones";
import { HandNote, Tape } from "@/components/main-levee";
import { Aubergine } from "@/components/illustrations/aliments";
import { UmiHead } from "@/components/umi";
import { SauceBowl } from "@/components/illustrations/assiette";
import { nombre, pluriel } from "@/lib/catalogue/quantites";
import { fcfa } from "@/lib/format";
import { prisma } from "@/lib/db";
import { auth } from "@/lib/auth/config";
import { sessionDeLaPage } from "../foyer/commun";
import { nombreDeNotes } from "@/lib/foyer/notes";
import { rafraichirPeremption } from "@/lib/stock/peremption";
import { estACote, estPlatDeFete } from "@/lib/planificateur/accompagnement";
import { lireMenuCourant } from "@/lib/planificateur/generation";
import { listeDuMenuActif } from "@/lib/courses/generation";
import { BoutonCuisine } from "@/app/(famille)/menu/bouton-cuisine";

export default async function HomePage() {
  // Sans foyer décrit, on invite le parent à le faire (EF-03).
  const session = await sessionDeLaPage();
  const sansFoyer = !session?.householdId;
  // Foyer décrit mais aucun plat noté : on invite à noter les plats (EF-04).
  // Une personne en lecture seule ne peut pas noter : pas d'invitation pour elle.
  const sansNotes =
    session && !sansFoyer && session.acces !== "view"
      ? (await nombreDeNotes(session)) === 0
      : false;
  // Le nom vient du compte connecté (enregistré à l'inscription) : on garde le premier mot.
  const prenom = (await auth())?.user?.name?.trim().split(/\s+/)[0];
  // Date du jour à Abidjan, quel que soit le pays du serveur : « mercredi 14 octobre ».
  const aujourdhui = new Intl.DateTimeFormat("fr-FR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "Africa/Abidjan",
  }).format(new Date());

  // Menu courant et liste de courses (données réelles)
  const menu = session && !sansFoyer ? await lireMenuCourant(session) : null;
  const listeInfo = session && !sansFoyer ? await listeDuMenuActif(session) : null;
  const foyer = session?.householdId
    ? await prisma.household.findUnique({
        where: { id: session.householdId },
        select: { weeklyBudgetFcfa: true },
      })
    : null;

  // Repas de ce soir (Abidjan = UTC+0, toISOString donne la bonne date)
  const todayIso = new Date().toISOString().slice(0, 10);
  // Un dîner ordinaire ; un soir de fête, ses plats sont présentés ensemble
  const dinerCeSoir =
    menu?.meals.find((m) => m.date === todayIso && m.slot === "dinner" && !m.course) ?? null;
  const platsDeFeteCeSoir =
    menu?.meals.filter((m) => m.date === todayIso && m.slot === "dinner" && estPlatDeFete(m))
      .length ?? 0;

  // Compteurs et budget
  const mealsCount = menu?.meals.filter((m) => !estACote(m)).length ?? 0;
  const itemsCount = listeInfo?.liste?.items.length ?? 0;
  const budgetTotal = foyer?.weeklyBudgetFcfa ?? 0;
  // Le prix des courses à payer, pas seulement des quantités cuisinées
  const budgetEstime =
    (menu && listeInfo?.menuId === menu.id && listeInfo.liste?.estimatedTotalFcfa) ||
    (menu?.estimatedCostFcfa ?? 0);
  const reste = Math.max(0, budgetTotal - budgetEstime);
  const budgetPct = budgetTotal > 0 ? Math.round((budgetEstime / budgetTotal) * 100) : 0;

  // EF-15 : rafraîchir les statuts de péremption et récupérer les alertes
  const alertes =
    session && !sansFoyer
      ? ((await rafraichirPeremption(session).catch(() => null))?.alertes ?? [])
      : [];
  const premiereAlerte = alertes[0] ?? null;

  return (
    <>
      <header className="flex items-start justify-between gap-3">
        <div>
          <HandNote className="text-[21px] text-carmin" tilt={-2}>
            {aujourdhui}
          </HandNote>
          <h1 className="retro mt-1 text-[26px] leading-[1.3]">
            On mange quoi ce soir
            {prenom ? (
              <>
                ,
                <br />
                {prenom}&nbsp;?
              </>
            ) : (
              <>&nbsp;?</>
            )}
          </h1>
        </div>
        <Link
          href="/foyer"
          aria-label="Mon foyer"
          className="press flex h-12 w-12 shrink-0 rotate-6 items-center justify-center rounded-full border-[2.5px] border-foret bg-rose"
        >
          <UserIcon size={26} />
        </Link>
      </header>

      {sansFoyer && (
        <Link
          href="/foyer"
          className="press paper-shadow relative mt-5 flex items-center gap-3 rounded-[20px_16px_22px_18px] border-[2.5px] border-foret bg-or p-4 text-foret"
        >
          <UmiHead size={44} />
          <span className="flex-1">
            <span className="block font-display text-lg font-semibold leading-tight">
              Décris ton foyer
            </span>
            <span className="text-sm font-bold">pour recevoir ton premier menu de la semaine</span>
          </span>
          <ArrowRight size={22} strokeWidth={2.8} />
        </Link>
      )}

      {sansNotes && (
        <Link
          href="/foyer/plats"
          className="press paper-shadow relative mt-5 flex items-center gap-3 rounded-[20px_16px_22px_18px] border-[2.5px] border-foret bg-or p-4 text-foret"
        >
          <UmiHead size={44} />
          <span className="flex-1">
            <span className="block font-display text-lg font-semibold leading-tight">
              Note vos plats
            </span>
            <span className="text-sm font-bold">pour des menus à votre goût</span>
          </span>
          <ArrowRight size={22} strokeWidth={2.8} />
        </Link>
      )}

      {/* Repas de ce soir */}
      {dinerCeSoir ? (
        <>
          <section className="wonky-lg relative mt-5 min-h-[188px] animate-pop bg-palme p-5 text-creme">
            <Tape className="-top-[11px] left-[26px] -rotate-[5deg]" />
            <SauceBowl size={156} className="absolute -right-1.5 top-[18px] animate-float" />
            <HandNote className="relative text-2xl text-or">ce soir&nbsp;→</HandNote>
            <h2 className="relative mt-1.5 max-w-[180px] font-display text-[27px] font-semibold leading-[1.02]">
              {dinerCeSoir.recipe.title}
            </h2>
            <p className="relative mt-2 text-sm font-bold opacity-90">
              {dinerCeSoir.recipe.minutes} min · pour {dinerCeSoir.servings} ·{" "}
              {fcfa(dinerCeSoir.recipe.coutFcfa, false)} F
            </p>
            <div className="relative mt-3.5 flex gap-2">
              <Link
                href={`/recettes/${dinerCeSoir.recipe.id}`}
                className="press wonky flex h-11 items-center bg-or px-4 text-sm font-extrabold text-foret"
              >
                Voir la recette
              </Link>
              <Link
                href="/chat"
                className="flex h-11 items-center px-2 text-sm font-extrabold underline decoration-wavy underline-offset-[5px]"
              >
                changer
              </Link>
            </div>
          </section>
          {/* Une fois cuisiné, ses ingrédients sortent du stock */}
          {menu?.status === "active" &&
            session?.acces !== "view" &&
            !dinerCeSoir.leftoverFromId && (
              <div className="mt-2.5 pl-1">
                <BoutonCuisine
                  repasId={dinerCeSoir.id}
                  dejaCuisine={dinerCeSoir.status === "cooked"}
                  date={dinerCeSoir.date}
                  creneau="dinner"
                />
              </div>
            )}
        </>
      ) : (
        !sansFoyer && (
          <section className="wonky-lg relative mt-5 min-h-[188px] animate-pop bg-palme p-5 text-creme">
            <Tape className="-top-[11px] left-[26px] -rotate-[5deg]" />
            <SauceBowl size={156} className="absolute -right-1.5 top-[18px] animate-float" />
            <HandNote className="relative text-2xl text-or">ce soir&nbsp;→</HandNote>
            <h2 className="relative mt-1.5 max-w-[200px] font-display text-[27px] font-semibold leading-[1.02]">
              {platsDeFeteCeSoir > 0 ? "Repas de fête" : "Pas de repas prévu"}
            </h2>
            {platsDeFeteCeSoir > 0 && (
              <p className="relative mt-2 text-sm font-bold opacity-90">
                {platsDeFeteCeSoir} plat{platsDeFeteCeSoir > 1 ? "s" : ""} au menu
              </p>
            )}
            <div className="relative mt-5 flex gap-2">
              <Link
                href="/menu"
                className="press wonky flex h-11 items-center bg-or px-4 text-sm font-extrabold text-foret"
              >
                {platsDeFeteCeSoir > 0 ? "Voir les plats" : menu ? "Voir le menu" : "Préparer mon menu"}
              </Link>
            </div>
          </section>
        )
      )}

      {/* Post-it : alerte péremption (EF-15) */}
      {premiereAlerte && (
        <Link
          href="/stock"
          className="press paper-shadow relative mt-[18px] flex -rotate-[1.4deg] items-center gap-3 rounded-[3px_3px_10px_3px] bg-or px-3.5 py-3"
        >
          <Tape
            color="bg-creme"
            className="-top-[9px] left-1/2 h-4 w-[46px] -translate-x-1/2 rotate-3"
          />
          <Aubergine size={46} className="shrink-0 animate-float" />
          <span className="flex-1">
            <span className="block text-[15px] font-extrabold leading-snug">
              {nombre(premiereAlerte.quantity)}{" "}
              {pluriel(premiereAlerte.unitLabel, premiereAlerte.quantity)}{" "}
              {premiereAlerte.ingredientName.toLowerCase()} à utiliser vite
            </span>
            <span className="block font-hand text-xl font-bold leading-tight text-carmin">
              {premiereAlerte.joursRestants === 0
                ? "c'est aujourd'hui !"
                : premiereAlerte.joursRestants === 1
                  ? "plus qu'un jour !"
                  : `encore ${premiereAlerte.joursRestants} jours !`}
            </span>
          </span>
        </Link>
      )}
      {alertes.length > 1 && (
        <Link
          href="/stock"
          className="mt-1 block text-center font-hand text-lg font-bold text-carmin"
        >
          + {alertes.length - 1} autre{alertes.length > 2 ? "s" : ""} produit
          {alertes.length > 2 ? "s" : ""} à utiliser vite
        </Link>
      )}

      {/* Raccourcis en colonnes décalées (pas une grille parfaite) */}
      <div className="mt-[18px] flex gap-2.5">
        <div className="flex flex-1 flex-col gap-2.5">
          <Link
            href="/menu"
            className="press flex h-[120px] flex-col justify-between rounded-[22px_28px_20px_24px] bg-sirop p-3.5 text-puce"
          >
            <CalendarIcon size={30} />
            <span>
              <span className="block font-display text-lg font-semibold leading-tight">
                La semaine
              </span>
              <span className="font-hand text-lg font-bold">{mealsCount} repas prévus</span>
            </span>
          </Link>
          <Link
            href="/stock/suggestions"
            className="press flex h-20 items-center gap-2.5 rounded-[20px_18px_26px_20px] bg-rose px-3.5 text-puce"
          >
            <FridgeIcon size={28} />
            <span className="font-display text-[17px] font-semibold leading-tight">
              Vider le frigo
            </span>
          </Link>
        </div>
        <div className="flex flex-1 flex-col gap-2.5">
          <Link
            href="/courses"
            className="press flex h-20 items-center gap-2.5 rounded-[24px_20px_20px_26px] bg-lagon px-3.5"
          >
            <CartIcon size={28} />
            <span>
              <span className="block font-display text-[17px] font-semibold leading-tight">
                Les courses
              </span>
              <span className="font-hand text-[17px] font-bold">{itemsCount} articles</span>
            </span>
          </Link>
          <Link
            href="/chat"
            className="press flex h-[120px] flex-col justify-between rounded-[26px_22px_28px_20px] bg-foret p-3.5 text-or"
          >
            <UmiHead size={36} />
            <span>
              <span className="block font-display text-lg font-semibold leading-tight">
                Demande à Umi
              </span>
              <span className="font-hand text-[17px] font-bold text-creme">elle a une idée</span>
            </span>
          </Link>
        </div>
      </div>

      {/* Delivery & Dashboard */}
      <div className="mt-2.5 flex gap-2.5">
        <Link
          href="/delivery"
          className="press flex flex-1 items-center gap-2.5 rounded-[20px_24px_18px_22px] bg-mangue px-3.5 py-3.5 text-puce"
        >
          <TruckIcon size={26} />
          <span className="font-display text-[15px] font-semibold leading-tight">Delivery</span>
        </Link>
        <Link
          href="/dashboard"
          className="press flex flex-1 items-center gap-2.5 rounded-[24px_20px_22px_18px] bg-biscuit px-3.5 py-3.5 text-puce"
        >
          <ChartIcon size={26} />
          <span className="font-display text-[15px] font-semibold leading-tight">Dépenses</span>
        </Link>
      </div>

      {/* Catalogue des recettes */}
      <Link
        href="/recettes"
        className="press mt-2.5 flex min-h-[60px] items-center justify-between gap-3 rounded-[18px_24px_20px_22px] border-[2.5px] border-foret bg-creme px-4 py-3"
      >
        <span>
          <span className="block font-display text-[17px] font-semibold leading-tight">
            Toutes les recettes
          </span>
          <span className="font-hand text-[17px] font-bold text-carmin">garba, taboulé, dal…</span>
        </span>
        <ArrowRight size={22} strokeWidth={2.8} />
      </Link>

      {/* Budget, en simple ligne */}
      {budgetTotal > 0 && (
        <section className="mt-4 w-[220px]" aria-label="Budget de la semaine">
          <div className="flex items-baseline justify-between text-[13px] font-extrabold">
            <span>
              ≈ {fcfa(budgetEstime, false)} F sur {fcfa(budgetTotal, false)}
            </span>
            <span className="font-hand text-lg text-palme">reste {fcfa(reste, false)}</span>
          </div>
          <div
            className="mt-1 h-2.5 overflow-hidden rounded-[6px_10px_8px_6px] bg-sable"
            role="progressbar"
            aria-valuenow={Math.min(budgetPct, 100)}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div
              className="h-full animate-grow rounded-[6px_10px_8px_6px] bg-palme"
              style={{ width: `${Math.min(budgetPct, 100)}%` }}
            />
          </div>
        </section>
      )}
    </>
  );
}
