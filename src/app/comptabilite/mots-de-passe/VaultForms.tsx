"use client";

import { useEffect, useState } from "react";
import { submitVault, type VaultListing, type VaultResult } from "./actions";

export function VaultForms({ category }: { category: string }) {
  const [listing, setListing] = useState<VaultListing>();
  const [result, setResult] = useState<VaultResult>({});
  const [pending, setPending] = useState(false);
  const [selection, setSelection] = useState("");
  const [adding, setAdding] = useState(false);
  const operation = !listing ? "list" : adding ? "add" : "reveal";

  useEffect(() => {
    if (!result.secret) return;
    const hide = () => setResult({});
    const timeout = window.setTimeout(hide, 30000);
    window.addEventListener("pagehide", hide);
    document.addEventListener("visibilitychange", hide);
    return () => {
      window.clearTimeout(timeout);
      window.removeEventListener("pagehide", hide);
      document.removeEventListener("visibilitychange", hide);
    };
  }, [result.secret]);

  return (
    <div className="card space-y-4 p-5">
      {listing && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-secondary" disabled={pending} onClick={() => { setAdding(!adding); setResult({}); }}>
            {adding ? "Consulter un accès" : "Ajouter un accès"}
          </button>
          <button type="button" className="btn-secondary" disabled={pending} onClick={() => { setListing(undefined); setResult({}); setAdding(false); setSelection(""); }}>
            Verrouiller le coffre
          </button>
        </div>
      )}

      {listing && !adding && !listing.entries.length ? (
        <p>Aucun accès enregistré dans cette rubrique.</p>
      ) : (
        <form key={operation} method="post" className="space-y-4" onSubmit={async (event) => {
          event.preventDefault();
          const form = event.currentTarget;
          const data = new FormData(form);
          setPending(true);
          setResult({});
          form.reset();
          try {
            const next = await submitVault(category, operation, selection || null, data);
            if (next.listing) setListing(next.listing);
            if (next.saved) {
              setListing(undefined);
              setAdding(false);
              setSelection("");
            }
            setResult(next);
          } catch {
            setResult({ error: "Le coffre est momentanément indisponible." });
          } finally {
            setPending(false);
          }
        }}>
          {listing && adding && <>
            <label className="block text-sm">Client
              <select name="societeId" className="field" required defaultValue="">
                <option value="">Sélectionner un client</option>
                {listing.clients.map(({ id, nom }) => <option key={id} value={id}>{nom}</option>)}
              </select>
            </label>
            <label className="block text-sm">Nom de l’accès<input className="field" name="label" required maxLength={120} /></label>
            <label className="block text-sm">Identifiant client<input className="field" name="username" required autoComplete="off" maxLength={512} /></label>
            <label className="block text-sm">Mot de passe client<input className="field" name="password" type="password" required autoComplete="new-password" maxLength={1024} /></label>
          </>}
          {listing && !adding && (
            <label className="block text-sm">Accès à consulter
              <select required value={selection} onChange={(event) => { setSelection(event.target.value); setResult({}); }} className="field">
                <option value="">Sélectionner un accès</option>
                {listing.entries.map(({ id, label, societeId }) => (
                  <option key={id} value={id}>{listing.clients.find((client) => client.id === societeId)?.nom} · {label}</option>
                ))}
              </select>
            </label>
          )}
          <label className="block text-sm">Mot de passe ou code de connexion de votre compte<input className="field" name="accountPassword" type="password" required autoComplete="current-password" maxLength={512} /></label>
          <label className="block text-sm">Mot de passe du coffre<input className="field" name="vaultPassword" type="password" required autoComplete="off" maxLength={512} /></label>
          <button className="btn-primary" disabled={pending}>
            {pending ? "Vérification…" : operation === "list" ? "Ouvrir la rubrique" : adding ? "Enregistrer" : "Afficher pendant 30 secondes"}
          </button>
        </form>
      )}

      {result.error && <p role="alert" className="text-sm text-red-700">{result.error}</p>}
      {result.saved && <p role="status" className="text-sm text-green-700">Accès enregistré. Rouvrez la rubrique pour le consulter.</p>}
      {result.secret && (
        <div className="space-y-2 rounded-lg border border-slate-200 p-4">
          <p className="break-all">Identifiant · <code>{result.secret.username}</code></p>
          <p className="break-all">Mot de passe · <code>{result.secret.password}</code></p>
          <button type="button" className="btn-secondary" onClick={() => setResult({})}>Masquer</button>
        </div>
      )}
    </div>
  );
}
