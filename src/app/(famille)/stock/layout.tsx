import { redirect } from "next/navigation";
import { sessionDeLaPage } from "../foyer/commun";

/** Le stock et « Vider le frigo » demandent un foyer : la première étape est de le décrire. */
export default async function StockLayout({ children }: { children: React.ReactNode }) {
  const session = await sessionDeLaPage();
  if (!session.householdId) redirect("/foyer");
  return children;
}
