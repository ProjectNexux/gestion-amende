/** Delivery evidence is independent of the current portal visibility. */
export function fineDeliveryStatus(fine: { transmissionClient?: unknown; societesDestinataires?: string[] }) {
  const data = fine.transmissionClient && typeof fine.transmissionClient === "object" && !Array.isArray(fine.transmissionClient)
    ? fine.transmissionClient as Record<string, unknown> : {};
  const validDate = (value: unknown): value is string => typeof value === "string" && Number.isFinite(Date.parse(value));
  const history = Array.isArray(data.historique) ? data.historique : [];
  const historicDates = history.filter((entry): entry is { date: string; action: string } => !!entry && typeof entry === "object" && typeof entry.action === "string" && entry.action.startsWith("Transmis à ") && validDate(entry.date)).map(entry => entry.date).sort((a,b) => Date.parse(b)-Date.parse(a));
  const sentAt = validDate(data.transmisAt) ? data.transmisAt : historicDates[0] ?? null;
  const targets = Array.isArray(data.societes) ? data.societes.filter((value): value is string => typeof value === "string" && !!value.trim()) : typeof data.societe === "string" && data.societe.trim() ? [data.societe] : fine.societesDestinataires ?? [];
  return { sent: !!sentAt || targets.length > 0, sentAt, targets };
}
export function formatFineDeliveryDate(value: string) {
  return new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", dateStyle: "short", timeStyle: "short" }).format(new Date(value));
}
