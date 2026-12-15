export type FineFileInfo = { societe?: string | null; numDossier?: string | null; numAvis?: string | null; immatriculationOcr?: string | null; dateInfraction?: string | null };
export function fineFileExtension(mime: string) { return mime === "image/png" ? ".png" : mime === "image/jpeg" || mime === "image/jpg" ? ".jpg" : ".pdf"; }
export function safeFineFileName(name: string, mime: string) {
  const base = name.replace(/[\x00-\x1f\x7f/\\:*?"<>|]/g, "_").trim().replace(/\.(?:pdf|jpe?g|png)$/i, "").replace(/[. ]+$/g, "").slice(0, 170);
  return `${base || "Contravention"}${fineFileExtension(mime)}`;
}
export function fineFileName(fine: FineFileInfo, scan: { fileMime: string; parsedData?: string | null }) {
  try { const metadata = JSON.parse(scan.parsedData ?? "{}"); if (typeof metadata?.fineDisplayFileName === "string" && metadata.fineDisplayFileName.trim()) return safeFineFileName(metadata.fineDisplayFileName, scan.fileMime); } catch { /* use automatic name */ }
  const company = fine.societe?.trim().replace(/\s+/g, "-");
  if (company) return safeFineFileName(["PV", fine.numAvis ? "Avis-" + fine.numAvis : fine.numDossier, company].filter(Boolean).join("_"), scan.fileMime);
  const date = fine.dateInfraction?.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  const iso = date ? `${date[3]}-${date[2]}-${date[1]}` : /^\d{4}-\d{2}-\d{2}$/.test(fine.dateInfraction ?? "") ? fine.dateInfraction : null;
  const parts = [fine.numDossier || "Contravention", fine.immatriculationOcr, iso, fine.numAvis ? `Avis-${fine.numAvis}` : null];
  return safeFineFileName(parts.filter(Boolean).join("_"), scan.fileMime);
}
export function fineFileDisposition(name: string, download: boolean) {
  const fallback = name.replace(/[^\x20-\x7e]|["\\]/g, "_");
  const encoded = encodeURIComponent(name).replace(/['()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${download ? "attachment" : "inline"}; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}
