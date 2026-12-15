"use client";
import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { renameFineFile } from "./file-actions";
export function FineFileNameForm({ id, initialName }: { id: string; initialName: string }) {
  const [name, setName] = useState(initialName), [pending, setPending] = useState(false), [message, setMessage] = useState("");
  const router = useRouter();
  useEffect(() => setName(initialName), [initialName]);
  async function save(automatic: boolean) {
    const data = new FormData(); data.set("fileName", name); if (automatic) data.set("mode", "auto");
    setPending(true); setMessage("");
    try { const result = await renameFineFile(id, data); setMessage(result.saved ? "Nom du fichier enregistré." : result.error ?? "Enregistrement impossible."); if (result.saved) router.refresh(); }
    catch { setMessage("Enregistrement impossible. Réessayez."); }
    finally { setPending(false); }
  }
  return <div className="space-y-2"><p className="break-all text-sm"><span className="text-slate-500">Nom de la pièce jointe : </span><strong>{initialName}</strong></p><details className="rounded-lg border border-slate-200 p-3"><summary className="cursor-pointer text-sm font-medium text-brand-600">Modifier le nom du fichier</summary><form className="mt-3 space-y-3" onSubmit={event => { event.preventDefault(); void save(false); }}><label className="block text-sm">Nom du fichier<input className="field mt-1" value={name} onChange={event => setName(event.target.value)} required maxLength={200} /></label><p className="text-xs text-slate-500">Ce nom sera utilisé pour la copie client, le téléchargement et la pièce jointe du mail.</p><div className="flex flex-wrap gap-2"><button className="btn-secondary" disabled={pending}>{pending ? "Enregistrement…" : "Enregistrer le nom"}</button><button type="button" className="btn-secondary" disabled={pending} onClick={() => void save(true)}>Rétablir le nom automatique</button></div></form></details>{message && <p role="status" className="text-sm text-slate-600">{message}</p>}</div>;
}
