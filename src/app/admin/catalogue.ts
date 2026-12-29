"use client";

import { useEffect, useState } from "react";

export type UniteCatalogue = { id: string; label: string };
export type IngredientCatalogue = {
  id: string;
  name: string;
  defaultUnitId: string | null;
  units: UniteCatalogue[];
};

/** Ingrédients et unités du catalogue, pour les listes déroulantes de l'administration. */
export function useCatalogue() {
  const [ingredients, setIngredients] = useState<IngredientCatalogue[]>([]);
  const [generiques, setGeneriques] = useState<UniteCatalogue[]>([]);

  useEffect(() => {
    fetch("/api/admin/ingredients")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => {
        setIngredients(d.ingredients);
        setGeneriques(d.unites);
      })
      // Les listes restent vides : l'envoi demandera de choisir un ingrédient
      .catch(() => undefined);
  }, []);

  /** Unités propres à l'ingrédient d'abord, puis celles qui valent pour tous. */
  const unitesDe = (ingredientId: string): UniteCatalogue[] => [
    ...(ingredients.find((i) => i.id === ingredientId)?.units ?? []),
    ...generiques,
  ];
  return { ingredients, unitesDe };
}
