"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/** Prépare le brouillon du menu sans passer par l'IA (ENF-03) ; la famille le valide ensuite. */
export function BoutonGenererMenu({ lundi }: { lundi: string }) {
  const router = useRouter();
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  async function generer() {
    setEnvoi(true);
    setErreur(null);
    try {
      const res = await fetch("/api/meal-plans/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ weekStart: lundi }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.error?.message ?? "Impossible de préparer le menu.");
      }
      router.refresh();
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Une erreur est survenue.");
      setEnvoi(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={generer}
        disabled={envoi}
        className="press mt-4 inline-flex h-12 items-center rounded-[14px_18px_16px_12px] bg-palme px-5 text-sm font-extrabold text-creme disabled:opacity-60"
      >
        {envoi ? "Je prépare le menu…" : "Préparer mon menu"}
      </button>
      {erreur && (
        <p role="alert" className="mt-3 text-sm font-bold text-carmin">
          {erreur}
        </p>
      )}
    </>
  );
}
