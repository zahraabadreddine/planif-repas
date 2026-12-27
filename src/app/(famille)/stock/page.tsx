import { sessionDeLaPage } from "../foyer/commun";
import { FridgePage } from "./frigo";

/** Mon frigo (EF-13 à EF-15). Une personne invitée en lecture seule voit le stock sans pouvoir le changer. */
export default async function StockPage() {
  const session = await sessionDeLaPage();
  return <FridgePage lectureSeule={session.acces === "view"} />;
}
