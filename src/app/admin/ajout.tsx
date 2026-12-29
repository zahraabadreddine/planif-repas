"use client";

import { useState } from "react";
import { PlusIcon } from "@/components/icones";
import { messageErreur } from "@/lib/admin/erreur";

// Éléments communs aux formulaires d'ajout de l'administration (EF-21).

const CHAMP =
  "min-h-11 w-full rounded-[8px_12px_10px_6px] border-2 border-sable bg-creme px-3 py-2 text-sm text-foret outline-none transition-colors focus:border-foret md:text-base";

export function Champ({
  label,
  ...props
}: { label: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="flex min-w-0 flex-col gap-1">
      <span className="text-xs font-bold text-cacao md:text-sm">{label}</span>
      <input className={CHAMP} {...props} />
    </label>
  );
}

export function Liste({
  label,
  children,
  ...props
}: { label: string } & React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <label className="flex min-w-0 flex-col gap-1">
      <span className="text-xs font-bold text-cacao md:text-sm">{label}</span>
      <select className={CHAMP} {...props}>
        {children}
      </select>
    </label>
  );
}

export function Case({
  label,
  ...props
}: { label: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-bold text-foret">
      <input type="checkbox" className="size-5 accent-palme" {...props} />
      {label}
    </label>
  );
}

export const texte = (form: FormData, nom: string) => String(form.get(nom) ?? "").trim();

/** Nombre saisi, ou undefined si le champ est vide ; « 1,5 » est accepté. */
export function nombreSaisi(form: FormData, nom: string): number | undefined {
  const valeur = texte(form, nom).replace(",", ".");
  return valeur === "" ? undefined : Number(valeur);
}

type Props<T> = {
  titre: string;
  route: string;
  // Nom de l'objet dans la réponse : { recipe }, { store }…
  cle: string;
  lire: (form: FormData) => unknown;
  onAjout: (cree: T) => void;
  onFerme?: () => void;
  children: React.ReactNode;
};

/** Bouton « Ajouter… » qui ouvre un formulaire, envoie les données et affiche l'erreur de l'API. */
export function FormulaireAjout<T>({
  titre,
  route,
  cle,
  lire,
  onAjout,
  onFerme,
  children,
}: Props<T>) {
  const [ouvert, setOuvert] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  function fermer() {
    setOuvert(false);
    setErreur(null);
    onFerme?.();
  }

  async function envoyer(evenement: React.FormEvent<HTMLFormElement>) {
    evenement.preventDefault();
    const donnees = lire(new FormData(evenement.currentTarget));
    setEnvoi(true);
    setErreur(null);
    try {
      const reponse = await fetch(route, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(donnees),
      });
      if (!reponse.ok) {
        setErreur(await messageErreur(reponse));
        return;
      }
      onAjout(((await reponse.json()) as Record<string, T>)[cle]);
      fermer();
    } catch {
      setErreur("Pas de connexion internet. Réessaie dans un instant.");
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <div className="mt-4">
      <button
        type="button"
        aria-expanded={ouvert}
        onClick={() => (ouvert ? fermer() : setOuvert(true))}
        className="press flex min-h-11 w-full items-center justify-center gap-2 rounded-[14px_18px_16px_12px] border-[2.5px] border-foret bg-palme/20 px-4 py-3 font-display text-sm font-bold text-foret md:text-base"
      >
        <PlusIcon size={16} />
        {titre}
      </button>
      {ouvert && (
        <form
          onSubmit={envoyer}
          className="mt-3 flex flex-col gap-3 rounded-[14px_18px_16px_12px] border-[2.5px] border-foret bg-[#FFFDF7] px-4 py-4 md:px-6"
        >
          {children}
          {erreur && (
            <p
              role="alert"
              className="rounded-lg bg-carmin/10 px-3 py-2 text-sm font-bold text-carmin"
            >
              {erreur}
            </p>
          )}
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={envoi}
              className="min-h-11 flex-1 rounded-[10px_14px_12px_8px] bg-palme px-3 text-sm font-bold text-creme disabled:opacity-50"
            >
              {envoi ? "Un instant…" : "Enregistrer"}
            </button>
            <button
              type="button"
              onClick={fermer}
              className="min-h-11 rounded-[10px_14px_12px_8px] bg-carmin/10 px-4 text-sm font-bold text-carmin"
            >
              Annuler
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
