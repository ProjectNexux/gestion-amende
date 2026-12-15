"use client";

import { Download, ExternalLink, FileText } from "lucide-react";
import { DocumentViewerModal } from "@/components/DocumentViewerModal";

const noop = () => {};

export function InlineDocument({ fileUrl, fileName, fileMime }: { fileUrl: string; fileName: string; fileMime: string }) {
  const image = ["image/jpeg", "image/jpg", "image/png"].includes(fileMime);
  if (fileMime === "application/pdf") {
    return (
      <section aria-label="Document original" className="min-w-0">
        <h2 className="sr-only">Document original</h2>
        <DocumentViewerModal key={fileUrl} open embedded expanded={false} onClose={noop} onToggleExpand={noop}
          fileUrl={fileUrl} downloadUrl={fileUrl + "?download=1"} fileName={fileName} fileMime={fileMime} />
      </section>
    );
  }
  return (
    <section className="card min-w-0 overflow-hidden">
      <header className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold">Document original</h2>
          <p className="truncate text-xs text-slate-500" title={fileName}>{fileName}</p>
        </div>
        <div className="flex shrink-0 gap-1">
          <a href={fileUrl} target="_blank" rel="noreferrer" aria-label="Ouvrir l’original dans un onglet" className="btn-secondary px-2"><ExternalLink size={16} /></a>
          <a href={fileUrl + "?download=1"} aria-label="Télécharger l’original" className="btn-secondary px-2"><Download size={16} /></a>
        </div>
      </header>
      {image ? (
        <div className="max-h-[73vh] overflow-auto bg-slate-100">
          <img src={fileUrl} alt={fileName} className="mx-auto block h-auto max-w-full" />
        </div>
      ) : (
        <p className="flex items-center gap-2 p-6 text-sm text-slate-600"><FileText size={18} /> Téléchargez le fichier pour l’ouvrir.</p>
      )}
    </section>
  );
}
