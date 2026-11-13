"use client";

import { useRef, useState } from "react";
import { Upload, Loader2 } from "lucide-react";

type UploadItem = {
  id: number;
  file: File;
  status: "queued" | "uploading" | "sent" | "duplicate" | "error";
  error?: string;
};

export function ScanUploadQueue({ onImported }: { onImported: () => void }) {
  const [items, setItems] = useState<UploadItem[]>([]);
  const [dragging, setDragging] = useState(false);
  const queue = useRef<UploadItem[]>([]);
  const running = useRef(false);
  const sequence = useRef(0);
  const input = useRef<HTMLInputElement>(null);
  const imported = useRef(onImported);
  imported.current = onImported;

  function update(next: UploadItem[]) {
    queue.current = next;
    setItems(next);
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
          const data = new FormData();
          data.append("file", current.file);
          data.append("queue", "true");
          const response = await fetch("/api/documents/import", { method: "POST", body: data, signal: AbortSignal.timeout(120_000) });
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
      imported.current();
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

  const sent = items.filter((item) => item.status === "sent").length;
  const duplicates = items.filter((item) => item.status === "duplicate").length;
  const errors = items.filter((item) => item.status === "error");
  const pending = items.filter((item) => item.status === "queued" || item.status === "uploading").length;
  const active = items.find((item) => item.status === "uploading");

  return (
    <section className={`mb-6 rounded-xl border-2 border-dashed p-5 ${dragging ? "border-brand-500 bg-brand-50" : "border-slate-200 bg-white"}`}
      aria-label="Envoyer des scans"
      onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => { event.preventDefault(); setDragging(false); addFiles(event.dataTransfer.files); }}>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-semibold text-slate-900">Envoyez tous vos scans</h2>
          <p className="mt-1 text-sm text-slate-600">Glissez vos fichiers ici ou sélectionnez-en plusieurs. Aucun nombre maximum par envoi.</p>
          <p className="mt-1 text-xs text-slate-500">PDF, JPG ou PNG · 25 Mo maximum par fichier, selon les limites de l’hébergement.</p>
        </div>
        <input ref={input} type="file" multiple accept=".pdf,.jpg,.jpeg,.png" className="sr-only" aria-label="Sélectionner plusieurs scans"
          onChange={(event) => { if (event.target.files) addFiles(event.target.files); event.target.value = ""; }} />
        <button type="button" className="btn-primary inline-flex items-center gap-2" onClick={() => input.current?.click()}>
          <Upload size={18} /> Ajouter des scans
        </button>
      </div>
      {items.length > 0 && (
        <div className="mt-4 border-t border-slate-100 pt-4 text-sm">
          <p role="status" aria-live="polite" className="text-slate-700">{sent} envoyé(s) · {pending} en attente · {duplicates} déjà présent(s) · {errors.length} échec(s)</p>
          {active && <p className="mt-2 flex items-center gap-2 text-brand-700"><Loader2 size={16} className="shrink-0 animate-spin" /><span className="truncate">Envoi de {active.file.name}</span></p>}
          {pending > 0 && <p className="mt-2 text-xs text-slate-500">Gardez cette page ouverte pendant l’envoi. Vous pouvez encore ajouter des fichiers ; l’analyse se poursuit automatiquement après leur réception.</p>}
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
