import { redirect } from "next/navigation";
import { sessionOuNull } from "@/lib/auth/garde";

/** Écran plein écran réservé aux comptes connectés. */
export default async function LayoutProtege({ children }: { children: React.ReactNode }) {
  if (!(await sessionOuNull())) redirect("/connexion");
  return children;
}
