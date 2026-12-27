// Relie une session au mot de passe du moment : quand il change, les sessions ouvertes avec
// l'ancien ne sont plus acceptées. Web Crypto : ce module est aussi chargé par le middleware.

/** Empreinte signée avec AUTHSECRET : elle ne révèle rien du mot de passe ni de son hachage. */
export async function empreinteDuMotDePasse(passwordHash: string): Promise<string> {
  const secret = process.env.AUTHSECRET;
  if (!secret) throw new Error("AUTHSECRET manquant");
  const encodeur = new TextEncoder();
  const cle = await crypto.subtle.importKey(
    "raw",
    encodeur.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    cle,
    encodeur.encode(`session:${passwordHash}`),
  );
  return [...new Uint8Array(signature)].map((o) => o.toString(16).padStart(2, "0")).join("");
}
