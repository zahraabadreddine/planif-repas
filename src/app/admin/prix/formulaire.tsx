"use client";

import { useState } from "react";
import { LIEUX } from "@/lib/libelles";
import { Champ, FormulaireAjout, Liste, nombreSaisi, texte } from "../ajout";
import { useCatalogue } from "../catalogue";

const lire = (form: FormData) => ({
  ingredientId: texte(form, "ingredientId"),
  unitId: texte(form, "unitId"),
  priceFcfa: nombreSaisi(form, "priceFcfa"),
  placeType: texte(form, "placeType"),
  source: texte(form, "source"),
  observedAt: texte(form, "observedAt"),
});

export function FormulairePrix<T>({ onAjout }: { onAjout: (cree: T) => void }) {
  const { ingredients, unitesDe } = useCatalogue();
  const [ingredientId, setIngredientId] = useState("");
  const choisi = ingredients.find((i) => i.id === ingredientId);
  return (
    <FormulaireAjout<T>
      titre="Ajouter un prix"
      route="/api/admin/prices"
      cle="price"
      lire={lire}
      onAjout={onAjout}
      onFerme={() => setIngredientId("")}
    >
      <div className="grid gap-3 md:grid-cols-2">
        <Liste
          label="Ingrédient"
          name="ingredientId"
          required
          value={ingredientId}
          onChange={(e) => setIngredientId(e.target.value)}
        >
          <option value="" disabled>
            Choisis…
          </option>
          {ingredients.map((i) => (
            <option key={i.id} value={i.id}>
              {i.name}
            </option>
          ))}
        </Liste>
        <Liste
          key={ingredientId}
          label="Pour une unité de"
          name="unitId"
          required
          defaultValue={choisi?.defaultUnitId ?? ""}
        >
          {ingredientId &&
            unitesDe(ingredientId).map((u) => (
              <option key={u.id} value={u.id}>
                {u.label}
              </option>
            ))}
        </Liste>
        <Champ label="Prix (FCFA)" name="priceFcfa" type="number" min={1} step={1} required />
        <Liste label="Lieu" name="placeType">
          {Object.entries(LIEUX).map(([valeur, libelle]) => (
            <option key={valeur} value={valeur}>
              {libelle}
            </option>
          ))}
        </Liste>
        <Liste label="Nature" name="source">
          <option value="team">relevé sur place</option>
          <option value="estimate">estimation</option>
        </Liste>
        <Champ
          label="Observé le"
          name="observedAt"
          type="date"
          required
          defaultValue={new Date().toISOString().slice(0, 10)}
        />
      </div>
    </FormulaireAjout>
  );
}
