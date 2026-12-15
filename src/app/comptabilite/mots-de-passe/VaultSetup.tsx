"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { setupVault } from "./actions";

export function VaultSetup() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  return <form className="card max-w-xl space-y-4 p-5" onSubmit={async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    form.reset(); setPending(true); setError("");
    try { const result = await setupVault(data); if (result.saved) router.refresh(); else setError(result.error ?? "Configuration impossible."); }
    catch { setError("Le coffre est momentanément indisponible."); }
    finally { setPending(false); }
  }}>
    <h2 className="text-lg font-semibold">Configurer mon coffre</h2>
    <p className="text-sm text-slate-600">Ce coffre est réservé à votre compte propriétaire. Choisissez un mot de passe différent de celui de votre compte et conservez-le en lieu sûr. Il vous sera demandé pour consulter ou ajouter les accès Banque et Impôts.</p>
    <label className="block text-sm">Mot de passe ou code de connexion de votre compte<input name="accountPassword" type="password" className="field" autoComplete="current-password" required maxLength={512} /></label>
    <label className="block text-sm">Nouveau mot de passe du coffre<input name="vaultPassword" type="password" className="field" autoComplete="new-password" required minLength={12} maxLength={512} /></label>
    <p className="text-xs text-slate-500">Au moins 12 caractères.</p>
    <label className="block text-sm">Confirmer le mot de passe du coffre<input name="confirmation" type="password" className="field" autoComplete="new-password" required minLength={12} maxLength={512} /></label>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    <button className="btn-primary" disabled={pending}>{pending ? "Configuration…" : "Activer mon coffre"}</button>
  </form>;
}
