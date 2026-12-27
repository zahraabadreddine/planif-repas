import { redirect } from "next/navigation";
import { sessionOuNull } from "@/lib/auth/garde";
import { CoqueMobile } from "@/components/coque-mobile";
import { UmamiLogo } from "@/components/logo";

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  // Déjà connectée : pas besoin de revoir ces écrans. Même vérification que les autres pages,
  // sinon une session périmée tournerait en boucle entre la connexion et l'accueil.
  if (await sessionOuNull()) redirect("/accueil");

  return (
    <CoqueMobile>
      <main className="flex min-h-dvh flex-col px-6 pb-10 pt-7 text-foret">
        <UmamiLogo className="-my-3.5 -ml-1.5" />
        {children}
      </main>
    </CoqueMobile>
  );
}
