"use client";

import { ALLERGENES } from "@/lib/validation/membre";
import { Case, Champ, FormulaireAjout, Liste, nombreSaisi, texte } from "../ajout";

export type Unite = { id: string; label: string };

type Props<T> = { unites: Unite[]; categories: string[]; onAjout: (cree: T) => void };

function lire(form: FormData) {
  const label = texte(form, "uniteLabel");
  return {
    name: texte(form, "name"),
    category: texte(form, "category"),
    allergens: form.getAll("allergens"),
    shelfLifeDays: {
      ambiant: nombreSaisi(form, "ambiant"),
      frigo: nombreSaisi(form, "frigo"),
      congelateur: nombreSaisi(form, "congelateur"),
    },
    // Disponible toute l'année, sauf indication contraire dans le catalogue de départ
    seasonalMonths: Array.from({ length: 12 }, (_, mois) => mois + 1),
    defaultUnitId: texte(form, "defaultUnitId") || null,
    unite: label ? { label, gramsEquivalent: nombreSaisi(form, "uniteGrammes") } : null,
  };
}

export function FormulaireIngredient<T>({ unites, categories, onAjout }: Props<T>) {
  const kilo = unites.find((u) => u.label === "kg")?.id ?? "";
  return (
    <FormulaireAjout<T>
      titre="Ajouter un ingrédient"
      route="/api/admin/ingredients"
      cle="ingredient"
      lire={lire}
      onAjout={onAjout}
    >
      <div className="grid gap-3 md:grid-cols-2">
        <Champ label="Nom" name="name" required maxLength={80} />
        <Liste label="Catégorie" name="category" required defaultValue="">
          <option value="" disabled>
            Choisis…
          </option>
          {categories.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </Liste>
      </div>
      <fieldset>
        <legend className="text-xs font-bold text-cacao md:text-sm">
          Allergènes : coche tous ceux qu&apos;il contient, les menus en dépendent
        </legend>
        <div className="mt-1 grid grid-cols-2 gap-x-3 md:grid-cols-4">
          {ALLERGENES.map((a) => (
            <Case key={a.valeur} label={a.libelle} name="allergens" value={a.valeur} />
          ))}
        </div>
      </fieldset>
      <div className="grid grid-cols-3 gap-3">
        <Champ label="Jours dehors" name="ambiant" type="number" min={0} />
        <Champ label="Jours au frigo" name="frigo" type="number" min={0} />
        <Champ label="Jours congelé" name="congelateur" type="number" min={0} />
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        <Liste key={kilo} label="Unité d'achat" name="defaultUnitId" defaultValue={kilo}>
          {unites.map((u) => (
            <option key={u.id} value={u.id}>
              {u.label}
            </option>
          ))}
        </Liste>
        <Champ label="Ou son unité du marché" name="uniteLabel" placeholder="tas, sachet…" />
        <Champ label="Poids de cette unité (g)" name="uniteGrammes" type="number" min={1} />
      </div>
    </FormulaireAjout>
  );
}
