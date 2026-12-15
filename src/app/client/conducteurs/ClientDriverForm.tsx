"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { CLIENT_DRIVER_FIELDS, type ClientDriverValues } from "@/lib/client-driver-fields";
import { saveClientDriver, type ClientDriverResult } from "./actions";
function inputDate(value: string | null | undefined) {
  if (!value) return "";
  const french = value.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return french ? `${french[3]}-${french[2]}-${french[1]}` : value.slice(0, 10);
}
export function ClientDriverForm({ driverId, fineId, initial = {} }: { driverId?: string; fineId?: string; initial?: ClientDriverValues }) {
  const [pending, setPending] = useState(false), [result, setResult] = useState<ClientDriverResult>({});
  const router = useRouter();
  return <form className="space-y-4" onSubmit={async event => {
    event.preventDefault(); const form = event.currentTarget, data = new FormData(form);
    setPending(true); setResult({});
    try { const response = await saveClientDriver(data); setResult(response); if (response.saved) { if (!driverId) form.reset(); router.refresh(); } }
    catch { setResult({ error: "Enregistrement impossible. Réessayez." }); }
    finally { setPending(false); }
  }}>
    {driverId && <input type="hidden" name="driverId" value={driverId} />}
    {fineId && <input type="hidden" name="contraventionId" value={fineId} />}
    <div className="grid gap-3 sm:grid-cols-2">{CLIENT_DRIVER_FIELDS.map(field => {
      const type = "type" in field ? field.type : "text";
      return <label key={field.name} className="block text-sm">{field.label}{"required" in field && field.required ? " *" : ""}<input className="field mt-1" name={field.name} type={type} required={"required" in field && field.required} maxLength={field.name === "adresse" ? 500 : 150} max={type === "date" ? new Date().toISOString().slice(0,10) : undefined} defaultValue={type === "date" ? inputDate(initial[field.name]) : initial[field.name] ?? (field.name === "pays" ? "France" : "")} /></label>;
    })}</div>
    <p className="text-xs text-slate-500">Ces informations sont accessibles à votre gestionnaire pour préparer le dossier.</p>
    {result.error && <p role="alert" className="text-sm text-red-700">{result.error}</p>}
    {result.saved && <p role="status" className="text-sm text-teal-700">{fineId ? "Conducteur enregistré et rattaché à cette contravention." : "Conducteur enregistré et disponible pour vos contraventions."}</p>}
    <button className="btn-primary" disabled={pending}>{pending ? "Enregistrement…" : fineId ? "Enregistrer et rattacher au PV" : "Enregistrer le conducteur"}</button>
  </form>;
}
