"use client";

import { useState } from "react";
import { CUISINES } from "@/lib/validation/foyer";
import { Case, Champ, FormulaireAjout, Liste, nombreSaisi, texte } from "../ajout";
import { useCatalogue } from "../catalogue";

const MOMENTS = [
  { valeur: "breakfast", libelle: "Petit déjeuner" },
  { valeur: "lunch", libelle: "Déjeuner" },
  { valeur: "dinner", libelle: "Dîner" },
];

type Ligne = { cle: number; ingredientId: string };

const LIENAJOUT = "min-h-11 self-start text-sm font-extrabold text-palme underline";
const LIENRETRAIT = "min-h-11 shrink-0 text-sm font-bold text-carmin disabled:opacity-40";

/** Une recette ajoutée reste « En attente » : elle n'est proposée qu'une fois relue et validée. */
export function FormulaireRecette<T>({ onAjout }: { onAjout: (cree: T) => void }) {
  const { ingredients, unitesDe } = useCatalogue();
  const [lignes, setLignes] = useState<Ligne[]>([{ cle: 0, ingredientId: "" }]);
  const [etapes, setEtapes] = useState([0]);
  const [suivante, setSuivante] = useState(1);

  function nouvelleCle() {
    setSuivante(suivante + 1);
    return suivante;
  }

  function reinitialiser() {
    setLignes([{ cle: 0, ingredientId: "" }]);
    setEtapes([0]);
    setSuivante(1);
  }

  const lire = (form: FormData) => ({
    title: texte(form, "title"),
    cuisine: texte(form, "cuisine"),
    mealTypes: form.getAll("mealTypes"),
    prepMinutes: nombreSaisi(form, "prepMinutes"),
    cookMinutes: nombreSaisi(form, "cookMinutes"),
    needsCooking: (nombreSaisi(form, "cookMinutes") ?? 0) > 0,
    servings: nombreSaisi(form, "servings"),
    difficulty: nombreSaisi(form, "difficulty"),
    // Le four est un filtre du planificateur : un foyer sans four ne verra pas la recette
    tags: form.get("four") ? ["four"] : [],
    validated: false,
    ingredients: lignes.map(({ cle }) => ({
      ingredientId: texte(form, `ingredient-${cle}`),
      unitId: texte(form, `unite-${cle}`),
      quantity: nombreSaisi(form, `quantite-${cle}`),
      optional: Boolean(form.get(`facultatif-${cle}`)),
    })),
    steps: etapes.map((cle) => ({
      text: texte(form, `etape-${cle}`),
      minutes: nombreSaisi(form, `minutes-${cle}`) ?? 0,
    })),
  });

  return (
    <FormulaireAjout<T>
      titre="Ajouter une recette"
      route="/api/admin/recipes"
      cle="recipe"
      lire={lire}
      onAjout={onAjout}
      onFerme={reinitialiser}
    >
      <div className="grid gap-3 md:grid-cols-2">
        <Champ label="Nom du plat" name="title" required minLength={2} maxLength={120} />
        <Liste label="Cuisine" name="cuisine">
          {CUISINES.map((c) => (
            <option key={c.valeur} value={c.valeur}>
              {c.libelle}
            </option>
          ))}
        </Liste>
      </div>
      <div className="flex flex-wrap gap-x-5">
        {MOMENTS.map((m) => (
          <Case
            key={m.valeur}
            label={m.libelle}
            name="mealTypes"
            value={m.valeur}
            defaultChecked={m.valeur !== "breakfast"}
          />
        ))}
        <Case label="Se fait au four" name="four" />
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Champ label="Préparation (min)" name="prepMinutes" type="number" min={0} required />
        <Champ label="Cuisson (min)" name="cookMinutes" type="number" min={0} required />
        <Champ
          label="Personnes"
          name="servings"
          type="number"
          min={1}
          max={20}
          defaultValue={4}
          required
        />
        <Liste label="Difficulté" name="difficulty">
          <option value="1">Facile</option>
          <option value="2">Moyen</option>
          <option value="3">Difficile</option>
        </Liste>
      </div>

      <h3 className="font-display text-sm font-bold text-puce">Ingrédients</h3>
      {lignes.map((ligne) => (
        <div
          key={ligne.cle}
          className="grid grid-cols-2 gap-2 border-b border-sable pb-2 md:grid-cols-5"
        >
          <Liste
            label="Ingrédient"
            name={`ingredient-${ligne.cle}`}
            required
            value={ligne.ingredientId}
            onChange={(e) =>
              setLignes((l) =>
                l.map((x) => (x.cle === ligne.cle ? { ...x, ingredientId: e.target.value } : x)),
              )
            }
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
          <Champ
            label="Quantité"
            name={`quantite-${ligne.cle}`}
            type="number"
            min={0}
            step="any"
            required
          />
          <Liste label="Unité" name={`unite-${ligne.cle}`} required>
            {ligne.ingredientId &&
              unitesDe(ligne.ingredientId).map((u) => (
                <option key={u.id} value={u.id}>
                  {u.label}
                </option>
              ))}
          </Liste>
          <Case label="Facultatif" name={`facultatif-${ligne.cle}`} />
          <button
            type="button"
            disabled={lignes.length === 1}
            onClick={() => setLignes((l) => l.filter((x) => x.cle !== ligne.cle))}
            className={LIENRETRAIT}
          >
            Retirer
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() => {
          const cle = nouvelleCle();
          setLignes((l) => [...l, { cle, ingredientId: "" }]);
        }}
        className={LIENAJOUT}
      >
        + Un autre ingrédient
      </button>

      <h3 className="font-display text-sm font-bold text-puce">Étapes</h3>
      {etapes.map((cle, i) => (
        <div key={cle} className="flex items-end gap-2">
          <div className="min-w-0 flex-1">
            <Champ label={`Étape ${i + 1}`} name={`etape-${cle}`} required />
          </div>
          <div className="w-20 shrink-0">
            <Champ label="Minutes" name={`minutes-${cle}`} type="number" min={0} />
          </div>
          <button
            type="button"
            disabled={etapes.length === 1}
            onClick={() => setEtapes((e) => e.filter((x) => x !== cle))}
            className={LIENRETRAIT}
          >
            Retirer
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() => {
          const cle = nouvelleCle();
          setEtapes((e) => [...e, cle]);
        }}
        className={LIENAJOUT}
      >
        + Une autre étape
      </button>
    </FormulaireAjout>
  );
}
