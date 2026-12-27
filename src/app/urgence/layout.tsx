import { redirect } from "next/navigation";
import { sessionOuNull } from "@/lib/auth/garde";
import { CoqueMobile } from "@/components/coque-mobile";

/** Écran plein écran réservé aux comptes connectés. */
export default async function LayoutProtege({ children }: { children: React.ReactNode }) {
  if (!(await sessionOuNull())) redirect("/connexion");
  return <CoqueMobile>{children}</CoqueMobile>;
}
