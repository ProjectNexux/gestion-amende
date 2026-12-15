"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ACCOUNTING_DOCUMENT_CATEGORIES } from "@/lib/accounting-documents";
import { uploadAccountingClientDocument } from "./actions";

export function UploadDocumentForm({ clientId }: { clientId: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ error?: string; saved?: boolean }>({});
  return <form className="card space-y-4 p-5" onSubmit={async event => {
    event.preventDefault(); const form = event.currentTarget; const data = new FormData(form);
    const file = data.get("file");
    if (file instanceof File && file.size > 4 * 1024 * 1024) { setMessage({ error: "Le fichier doit faire 4 Mo maximum." }); return; }
    setPending(true); setMessage({});
    try { const result = await uploadAccountingClientDocument(data); setMessage(result); if (result.saved) { form.reset(); router.refresh(); } }
    catch { setMessage({ error: "Envoi impossible. Vérifiez le fichier et réessayez." }); }
    finally { setPending(false); }
  }}>
    <h2 className="font-semibold">Ajouter un document à ce client</h2>
    <input type="hidden" name="societeId" value={clientId} />
    <label className="block text-sm">Type de document<select name="category" className="field" required>{Object.entries(ACCOUNTING_DOCUMENT_CATEGORIES).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
    <label className="block text-sm">Fichier<input type="file" name="file" className="mt-2 block w-full text-sm" accept="application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png" required /></label>
    <p className="text-xs text-slate-500">PDF, JPG ou PNG · 4 Mo maximum par fichier. Vous pouvez conserver plusieurs documents et versions.</p>
    {message.error && <p role="alert" className="text-sm text-red-700">{message.error}</p>}
    {message.saved && <p role="status" className="text-sm text-green-700">Document enregistré pour ce client.</p>}
    <button className="btn-primary" disabled={pending}>{pending ? "Enregistrement…" : "Joindre le document"}</button>
  </form>;
}
