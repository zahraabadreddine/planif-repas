"use client";

import { useState } from "react";
import { LIEUX } from "@/lib/libelles";
import { Champ, FormulaireAjout, Liste, nombreSaisi, texte } from "../ajout";

export type Quartier = { id: string; name: string; latitude: number; longitude: number };

const lire = (form: FormData) => ({
  name: texte(form, "name"),
  type: texte(form, "type"),
  neighborhoodId: texte(form, "neighborhoodId"),
  address: texte(form, "address"),
  latitude: nombreSaisi(form, "latitude"),
  longitude: nombreSaisi(form, "longitude"),
});

type Props<T> = { quartiers: Quartier[]; onAjout: (cree: T) => void };

export function FormulaireMagasin<T>({ quartiers, onAjout }: Props<T>) {
  const [quartierId, setQuartierId] = useState("");
  const quartier = quartiers.find((q) => q.id === quartierId);
  return (
    <FormulaireAjout<T>
      titre="Ajouter un magasin"
      route="/api/admin/stores"
      cle="store"
      lire={lire}
      onAjout={onAjout}
      onFerme={() => setQuartierId("")}
    >
      <div className="grid gap-3 md:grid-cols-2">
        <Champ label="Nom" name="name" required maxLength={100} />
        <Liste label="Type" name="type">
          {Object.entries(LIEUX).map(([valeur, libelle]) => (
            <option key={valeur} value={valeur}>
              {libelle}
            </option>
          ))}
        </Liste>
        <Liste
          label="Quartier"
          name="neighborhoodId"
          required
          value={quartierId}
          onChange={(e) => setQuartierId(e.target.value)}
        >
          <option value="" disabled>
            Choisis…
          </option>
          {quartiers.map((q) => (
            <option key={q.id} value={q.id}>
              {q.name}
            </option>
          ))}
        </Liste>
        <Champ label="Adresse" name="address" required maxLength={200} />
      </div>
      {/* Le centre du quartier par défaut ; à préciser pour des distances justes */}
      <div key={quartierId} className="grid grid-cols-2 gap-3">
        <Champ
          label="Latitude"
          name="latitude"
          type="number"
          step="any"
          required
          defaultValue={quartier?.latitude}
        />
        <Champ
          label="Longitude"
          name="longitude"
          type="number"
          step="any"
          required
          defaultValue={quartier?.longitude}
        />
      </div>
    </FormulaireAjout>
  );
}
