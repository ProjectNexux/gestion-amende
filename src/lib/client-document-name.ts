import { courrierTypeLabel } from "./courriers";
import { safeFineFileName } from "./fine-file-name";

type DocumentInfo = { type: string; data?: unknown; fileName: string; receivedAt: string | Date };
const currency = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });
const date = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris" });
const generated = /_\d{4}-\d{2}-\d{2}_\d{4}_[\w-]{8}\.(?:pdf|jpe?g|png)$/i;

function clean(value: unknown) {
  return typeof value === "string"
    ? value.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim()
    : "";
}

// Use the transmitted fields only. An AI draft or the technical scan name is not a title.
export function clientDocumentName(doc: DocumentInfo): string {
  if (doc.type === "client_envoi") return doc.fileName;
  const data = doc.data as Record<string, unknown> | null;
  const title = clean((data?.transmissionClient as { titre?: unknown } | null)?.titre);
  if (title && title !== doc.fileName && !generated.test(title)) return title;
  const type = courrierTypeLabel(doc.type);
  const ref = clean(data?.reference) || clean(data?.referenceAssureur);
  const amount = data?.montant ?? data?.montantDu;
  const price = typeof amount === "number" && Number.isFinite(amount) && amount > 0
    ? currency.format(amount) : "";
  if (ref || price) return [[type, ref].filter(Boolean).join(" "), price].filter(Boolean).join(" · ");
  if (!generated.test(doc.fileName) && clean(doc.fileName)) return clean(doc.fileName);
  const received = new Date(doc.receivedAt);
  return Number.isFinite(received.getTime()) ? type + " du " + date.format(received) : type;
}

export function clientDownloadName(doc: DocumentInfo & { fileMime: string }) {
  const label = clientDocumentName(doc);
  // Keep the extension dictated by the actual media type for renamed incoming files.
  return label === doc.fileName ? doc.fileName : safeFineFileName(label, doc.fileMime);
}
