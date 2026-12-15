export const ACCOUNTING_DOCUMENT_CATEGORIES = { kbis: "Kbis", rib: "RIB", autre: "Autre document" } as const;
export const MAX_ACCOUNTING_DOCUMENT_SIZE = 4 * 1024 * 1024;
export function isAccountingDocumentCategory(value: string): value is keyof typeof ACCOUNTING_DOCUMENT_CATEGORIES {
  return Object.hasOwn(ACCOUNTING_DOCUMENT_CATEGORIES, value);
}
export function accountingDocumentMime(bytes: Uint8Array): string | null {
  if (bytes.length >= 5 && Buffer.from(bytes.subarray(0, 5)).toString("ascii") === "%PDF-") return "application/pdf";
  if (bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "image/jpeg";
  if (bytes.length >= 8 && Buffer.from(bytes.subarray(0, 8)).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return "image/png";
  return null;
}
