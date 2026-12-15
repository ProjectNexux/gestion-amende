import type { ParsedFine } from "./fine-parser";

/** One mapping shared by extraction and persistence, so supported fields cannot be dropped. */
export const FINE_FIELD_KEYS = [
  "numAvis", "dateAvis", "echeanceSource", "dateReceptionAvis", "dateInfraction", "heureInfraction", "immatriculation",
  "natureInfraction", "lieuInfraction", "vitesseConstatee", "vitesseAutorisee", "pointsRetires",
  "montantAmende", "dateLimitePaiement", "vitesseRetenue", "montantMinore", "montantMajore",
  "numeroTelepaiement", "cleTelepaiement",
] as const;
export function fineFields(parsed: ParsedFine): Record<string, string | number | null> {
  return Object.fromEntries(FINE_FIELD_KEYS.map((key) => [key, key === "dateReceptionAvis" ? null : parsed[key] ?? null]));
}
export function fineExtras(json: string | null | undefined): Record<string, string | number> {
  try {
    const data = JSON.parse(json ?? "{}");
    if (!data || typeof data !== "object" || Array.isArray(data)) return {};
    return Object.fromEntries(FINE_FIELD_KEYS.filter((key) => typeof data[key] === "string" || typeof data[key] === "number").map((key) => [key, data[key]]));
  } catch { return {}; }
}
