"use client";

import { clientMarkDenonciationAction, clientMarkPaymentAction } from "../../../contraventions/actions";
import type { Conducteur } from "@prisma/client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { assignClientDriver, type ClientDriverResult } from "../../conducteurs/actions";
import { ClientDriverForm } from "../../conducteurs/ClientDriverForm";

type ClientContraventionActionsProps = {
  id: string;
  conducteurId: string | null;
  conducteur: Pick<Conducteur, "id" | "nom" | "prenom"> | null;
  conducteurs: Pick<Conducteur, "id" | "nom" | "prenom">[];
  statutDenonciation?: string | null;
  statutPaiement?: string | null;
  /** Quand true, n'affiche que les boutons paiement/dénonciation (utilisé dans les cartes
   * "Paiement"/"Dénonciation" de la barre latérale) — évite de dupliquer le formulaire conducteur
   * qui vit uniquement dans la carte "Conducteur impliqué". */
  onlyPaymentAndDenonciation?: boolean;
};

export function ClientContraventionActions({
  id,
  conducteurId,
  conducteur,
  conducteurs,
  statutDenonciation,
  statutPaiement,
  onlyPaymentAndDenonciation,
}: ClientContraventionActionsProps) {
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<ClientDriverResult>({});
  const router = useRouter();

  async function handleMarkDenonciation() {
    await clientMarkDenonciationAction(id);
  }

  async function handleMarkPayment() {
    await clientMarkPaymentAction(id);
  }

  return (
    <>
      {!onlyPaymentAndDenonciation && (
        <div className="space-y-4">
          {conducteurs.length > 0 && <form className="space-y-3" onSubmit={async event => {
            event.preventDefault(); const data = new FormData(event.currentTarget);
            setPending(true); setResult({});
            try { const next = await assignClientDriver(id, data); setResult(next); if (next.saved) router.refresh(); }
            catch { setResult({ error: "Enregistrement impossible. Réessayez." }); }
            finally { setPending(false); }
          }}>
            <label className="block text-sm">Conducteur concerné
              <select key={conducteurId} name="conducteurId" required defaultValue={conducteurs.some(c => c.id === conducteurId) ? conducteurId! : conducteurs.length === 1 ? conducteurs[0].id : ""} className="field mt-1">
                <option value="">Sélectionner le conducteur</option>
                {conducteurs.map(c => <option key={c.id} value={c.id}>{c.prenom} {c.nom}</option>)}
              </select>
            </label>
            <button type="submit" className="btn-primary text-sm" disabled={pending}>{pending ? "Enregistrement…" : "Confirmer le conducteur"}</button>
          </form>}
          {!conducteurs.length && <p className="text-sm text-slate-600">Ajoutez le conducteur concerné ci-dessous pour le rattacher à cette contravention.</p>}
          {result.error && <p role="alert" className="text-sm text-red-700">{result.error}</p>}
          {result.saved && <p role="status" className="text-sm text-teal-700">Conducteur transmis à votre gestionnaire pour ce dossier.</p>}
          <details className="rounded-lg border border-slate-200 p-4"><summary className="cursor-pointer font-medium text-teal-700">Ajouter un nouveau conducteur pour ce PV</summary><div className="mt-4"><ClientDriverForm fineId={id} /></div></details>
          <Link href="/client/conducteurs" className="inline-block text-sm text-teal-700 hover:underline">Compléter ou modifier mes conducteurs →</Link>
        </div>
      )}

      {/* Paiement */}
      {onlyPaymentAndDenonciation && statutPaiement !== "Payé" && (
        <button onClick={handleMarkPayment} className="btn-secondary w-full text-sm">
          Marquer comme payé
        </button>
      )}

      {/* Dénonciation */}
      {onlyPaymentAndDenonciation && statutDenonciation !== "Effectuée" && statutDenonciation !== "Non applicable" && (
        <button onClick={handleMarkDenonciation} className="btn-secondary w-full text-sm">
          Dénonciation effectuée
        </button>
      )}
    </>
  );
}
