"use client";

import { useActionState } from "react";
import { Send } from "lucide-react";
import { transmitReviewedDocument } from "./actions";

type FineFields = {
  numAvis: string | null;
  dateInfraction: string | null;
  heureInfraction: string | null;
  natureInfraction: string | null;
  lieuInfraction: string | null;
  montantAmende: number | null;
};

const fineFields = [
  { key: "numAvis", label: "Numéro d’avis" },
  { key: "dateInfraction", label: "Date de l’infraction", placeholder: "jj/mm/aaaa" },
  { key: "natureInfraction", label: "Nature de l’infraction", wide: true },
  { key: "heureInfraction", label: "Heure", placeholder: "hh:mm" },
  { key: "lieuInfraction", label: "Lieu" },
  { key: "montantAmende", label: "Montant (€)", type: "number" },
] as const;

export function ReviewForm({ kind, id, company, companies, fine }: {
  kind: "courrier" | "pv";
  id: string;
  company: string;
  companies: string[];
  fine: FineFields | null;
}) {
  const [state, action, pending] = useActionState(transmitReviewedDocument.bind(null, kind, id), {});
  return (
    <form action={action} className="card space-y-4 p-4 sm:p-5">
      <h2 className="font-semibold">{fine ? "Vérifier les informations de l’avis" : "Transmettre le courrier"}</h2>
      <label className="block space-y-1 text-sm font-medium">
        <span>Société destinataire</span>
        <select name="destinataire" required defaultValue={companies.includes(company) ? company : ""} className="field">
          <option value="">Sélectionner la société</option>
          {companies.map(name => <option key={name}>{name}</option>)}
        </select>
      </label>
      {fine && (
        <div className="grid gap-3 sm:grid-cols-2">
          {fineFields.map(field => (
            <label key={field.key} className={`space-y-1 text-sm font-medium ${"wide" in field ? "sm:col-span-2" : ""}`}>
              <span>{field.label}</span>
              <input name={field.key} type={"type" in field ? field.type : "text"} step={field.key === "montantAmende" ? "0.01" : undefined} min={field.key === "montantAmende" ? 0 : undefined}
                placeholder={"placeholder" in field ? field.placeholder : undefined} defaultValue={fine[field.key] ?? ""} className="field" />
            </label>
          ))}
        </div>
      )}
      {!fine && <label className="block space-y-1 text-sm font-medium"><span>Titre affiché au client (facultatif)</span><input name="titre" className="field" /></label>}
      {state.error && <p role="alert" className="text-sm text-rose-700">{state.error}</p>}
      <button type="submit" className="btn-primary min-h-11 gap-2" disabled={pending || !companies.length}>
        <Send size={16} aria-hidden="true" /> {pending ? "Transmission…" : fine ? "Enregistrer et transmettre au client" : "Transmettre au client"}
      </button>
      <p className="text-xs text-slate-500">Le document sera disponible dans le portail de la société sélectionnée.</p>
    </form>
  );
}
