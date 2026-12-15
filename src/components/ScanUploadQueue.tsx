"use client";

import { useEffect, useRef, useState } from "react";
import { uploadDocument } from "@/lib/upload-document-client";
import { Upload, Loader2 } from "lucide-react";

type UploadItem = {
  id: number;
  file: File;
  status: "queued" | "uploading" | "sent" | "duplicate" | "error";
  error?: string;
};

export function ScanUploadQueue({ onImported, initialFiles = [], documents = false, onQueueChange }: { onImported: () => void; initialFiles?: File[]; documents?: boolean; onQueueChange?: (state: { pending: number; failed: number }) => void }) {
  const [items, setItems] = useState<UploadItem[]>([]);
  const [dragging, setDragging] = useState(false);
  const queue = useRef<UploadItem[]>([]);
  const running = useRef(false);
  const sequence = useRef(0);
  const input = useRef<HTMLInputElement>(null);
  const seeded = useRef(false);
  const changed = useRef(onQueueChange);
  changed.current = onQueueChange;
  const imported = useRef(onImported);
  imported.current = onImported;

  function update(next: UploadItem[]) {
    queue.current = next;
    setItems(next);
    changed.current?.({ pending: next.filter(item => item.status === "queued" || item.status === "uploading").length, failed: next.filter(item => item.status === "error").length });
  }

  async function drain() {
    if (running.current) return;
    running.current = true;
    try {
      let item: UploadItem | undefined;
      while ((item = queue.current.find((entry) => entry.status === "queued"))) {
        const current = item;
        update(queue.current.map((entry) => entry.id === current.id ? { ...entry, status: "uploading" } : entry));
        let status: UploadItem["status"] = "sent";
        let error: string | undefined;
        try {
          const response = await uploadDocument(current.file, true);
          const result = await response.json().catch(() => null);
          if (!response.ok) throw new Error(result?.error ?? (response.status === 413 ? "Fichier trop volumineux pour cet hébergement." : "Envoi impossible. Réessayez."));
          if (!result || (!result.id && !result.duplicateFile)) throw new Error("Réponse inattendue. Réessayez l’envoi.");
          status = result.duplicateFile ? "duplicate" : "sent";
        } catch (cause) {
          status = "error";
          error = cause instanceof Error ? cause.message : "Envoi impossible. Réessayez.";
        }
        update(queue.current.map((entry) => entry.id === current.id ? { ...entry, status, error } : entry));
      }
    } finally {
      running.current = false;
      if (queue.current.some(item => item.status === "sent")) imported.current();
    }
  }

  function addFiles(files: FileList | File[]) {
    const additions: UploadItem[] = Array.from(files).map((file) => {
      const error = !/\.(pdf|jpe?g|png)$/i.test(file.name)
        ? "Utilisez un fichier PDF, JPG ou PNG."
        : file.size === 0 ? "Le fichier est vide."
        : file.size > 25 * 1024 * 1024 ? "Le fichier dépasse 25 Mo." : undefined;
      return { id: sequence.current++, file, status: error ? "error" : "queued", error };
    });
    update([...queue.current, ...additions]);
    void drain();
  }

  useEffect(() => {
    if (!seeded.current && initialFiles.length) { seeded.current = true; addFiles(initialFiles); }
  }, [initialFiles]);

  const sent = items.filter((item) => item.status === "sent").length;
  const duplicates = items.filter((item) => item.status === "duplicate").length;
  const errors = items.filter((item) => item.status === "error");
  const pending = items.filter((item) => item.status === "queued" || item.status === "uploading").length;
  const active = items.find((item) => item.status === "uploading");

  useEffect(() => {
    if (!pending) return;
    const protect = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", protect);
    return () => window.removeEventListener("beforeunload", protect);
  }, [pending]);

  return (
    <section className={`mb-6 rounded-xl border-2 border-dashed p-5 ${dragging ? "border-brand-500 bg-brand-50" : "border-slate-200 bg-white"}`}
      aria-label={documents ? "Importer plusieurs documents" : "Envoyer des scans"}
      onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => { event.preventDefault(); setDragging(false); addFiles(event.dataTransfer.files); }}>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-semibold text-slate-900">{documents ? "Import de vos documents" : "Envoyez tous vos scans"}</h2>
          <p className="mt-1 text-sm text-slate-600">Glissez vos fichiers ici ou sélectionnez-en plusieurs. Aucun nombre maximum par envoi.</p>
          <p className="mt-1 text-xs text-slate-500">PDF, JPG ou PNG · 25 Mo maximum par fichier.</p>
        </div>
        <input ref={input} type="file" multiple accept=".pdf,.jpg,.jpeg,.png" className="sr-only" aria-label={documents ? "Sélectionner plusieurs documents" : "Sélectionner plusieurs scans"}
          onChange={(event) => { if (event.target.files) addFiles(event.target.files); event.target.value = ""; }} />
        <button type="button" className="btn-primary inline-flex items-center gap-2" onClick={() => input.current?.click()}>
          <Upload size={18} /> {documents ? "Ajouter d’autres documents" : "Ajouter des scans"}
        </button>
      </div>
      {items.length > 0 && (
        <div className="mt-4 border-t border-slate-100 pt-4 text-sm">
          <p role="status" aria-live="polite" className="text-slate-700">{sent} enregistré(s) · {pending} en attente · {duplicates} déjà présent(s) · {errors.length} échec(s)</p>
          {active && <p className="mt-2 flex items-center gap-2 text-brand-700"><Loader2 size={16} className="shrink-0 animate-spin" /><span className="truncate">Envoi de {active.file.name}</span></p>}
          {pending > 0 && <p className="mt-2 text-xs text-slate-500">Gardez cette page ouverte pendant l’envoi. Vous pouvez encore ajouter des fichiers ; l’analyse se poursuit automatiquement après leur réception.</p>}
          <ul aria-label="Progression par document" className="mt-3 max-h-64 space-y-2 overflow-y-auto">{items.map(item => <li key={item.id} className="flex min-w-0 items-start justify-between gap-3 rounded-lg border border-slate-100 bg-slate-50 p-2 text-xs"><span className="min-w-0 [overflow-wrap:anywhere]">{item.file.name}</span><span className={`shrink-0 font-medium ${item.status === "error" ? "text-red-700" : item.status === "sent" || item.status === "duplicate" ? "text-emerald-700" : "text-brand-700"}`}>{({ queued: "En attente", uploading: "Envoi…", sent: "Enregistré", duplicate: "Déjà présent", error: "Échec" })[item.status]}</span></li>)}</ul>
          {errors.length > 0 && (
            <div className="mt-3 text-red-700">
              <ul className="space-y-1">{errors.slice(-10).map((item) => <li key={item.id}>{item.file.name} : {item.error}</li>)}</ul>
              <button type="button" className="mt-2 font-medium underline" onClick={() => {
                update(queue.current.map((item) => item.status === "error" ? { ...item, status: "queued", error: undefined } : item));
                void drain();
              }}>Réessayer les envois en échec</button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
