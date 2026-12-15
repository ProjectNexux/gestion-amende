import { fineFileName, safeFineFileName, type FineFileInfo } from "@/lib/fine-file-name";
const labels: Record<string, string> = {
  document: "Courrier-a-verifier", inconnu: "Courrier-a-verifier", facture: "Facture", impot: "Document-fiscal",
  mise_en_demeure: "Mise-en-demeure", certificat_immatriculation: "Carte-grise",
  retard_paiement: "Retard-paiement", carte_identite: "Carte-identite",
  permis_conduire: "Permis-conduire", sinistre: "Sinistre", pub: "Publicite",
  urssaf: "URSSAF", satd: "Saisie-administrative", cession_creance: "Cession-de-creance",
  avis_cotisation: "Avis-de-cotisation",
};
const scanDateFormat = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
/** Computed names apply to existing imports without changing the original file or deduplication key. */
export function scanFileName(scan: { id: string; societe: string; fileMime: string; parsedData?: string | null; receivedAt: Date | string }, courrierType?: string | null, fine?: FineFileInfo | null) {
  if (fine) return fineFileName(fine, scan);
  const date = new Date(scan.receivedAt);
  const parts = Number.isFinite(date.getTime()) ? scanDateFormat.formatToParts(date) : [];
  const part = (type: string) => parts.find(p => p.type === type)?.value;
  const stamp = parts.length ? `${part("year")}-${part("month")}-${part("day")}_${part("hour")}${part("minute")}` : "Date-inconnue";
  const company = scan.societe.trim().replace(/\s+/g, "-").slice(0,45);
  return safeFineFileName([labels[courrierType ?? ""] ?? "Scan-a-verifier", company, stamp, scan.id.slice(-8)].filter(Boolean).join("_"), scan.fileMime);
}
