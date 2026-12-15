"use client";
import { useState } from "react";
export function AnalyzeFineButton({ id }: { id: string }) {
  const [pending, setPending] = useState(false), [message, setMessage] = useState("");
  return <div className="space-y-2"><button type="button" className="btn-secondary" disabled={pending} onClick={async () => {
    if (document.getElementById("pv-edit-form")?.dataset.dirty === "true") { setMessage("Enregistrez vos modifications avant de relancer la lecture du document."); return; }
    setPending(true); setMessage("");
    try { const r = await fetch(`/api/contraventions/${id}/analyze`, { method: "POST" }); const data = await r.json(); setMessage(data.message ?? data.error ?? "Lecture terminée."); if (r.ok && data.readable) window.location.reload(); }
    catch { setMessage("Lecture indisponible. Réessayez dans quelques instants."); }
    finally { setPending(false); }
  }}>{pending ? "Lecture de l’avis en cours…" : "Compléter automatiquement depuis l’avis"}</button>{message && <p role="status" className="text-sm text-slate-600">{message}</p>}</div>;
}
