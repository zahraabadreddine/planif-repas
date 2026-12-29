"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { cx } from "@/lib/format";
import type { ChoixPetitDejeuner } from "@/lib/validation/petit-dejeuner";

const OPTIONS: { choix: ChoixPetitDejeuner; libelle: string }[] = [
  { choix: "sucré", libelle: "Sucré" },
  { choix: "salé", libelle: "Salé" },
  { choix: "les deux", libelle: "Les deux" },
  { choix: "non", libelle: "Pas de petit déj" },
];

/** « Vous prenez un petit déjeuner ? » : la réponse sert au prochain menu préparé. */
export function ChoixPetitDejeunerFoyer({ actuel }: { actuel: ChoixPetitDejeuner | null }) {
  const router = useRouter();
  const [choisi, setChoisi] = useState(actuel);
  const [envoi, setEnvoi] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function choisir(choix: ChoixPetitDejeuner) {
    setEnvoi(true);
    setMessage(null);
    try {
      const res = await fetch("/api/household/breakfast", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ choix }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.error?.message ?? "Impossible d'enregistrer ton choix.");
      }
      setChoisi(choix);
      setMessage("C'est noté pour le prochain menu.");
      router.refresh();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Une erreur est survenue.");
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <section className="mt-4 rounded-[20px_26px_22px_24px] bg-white px-4 py-3.5">
      <h2 className="font-display text-[17px] font-semibold">Vous prenez un petit déjeuner ?</h2>
      <div className="mt-2.5 flex flex-wrap gap-2">
        {OPTIONS.map(({ choix, libelle }) => (
          <button
            key={choix}
            type="button"
            disabled={envoi}
            aria-pressed={choisi === choix}
            onClick={() => choisir(choix)}
            className={cx(
              "press min-h-11 rounded-[14px_18px_16px_12px] px-4 text-sm font-extrabold disabled:opacity-60",
              choisi === choix ? "bg-palme text-creme" : "bg-creme text-foret",
            )}
          >
            {libelle}
          </button>
        ))}
      </div>
      <p role="status" className="mt-2 text-[13px] font-bold text-cacao">
        {message}
      </p>
    </section>
  );
}
