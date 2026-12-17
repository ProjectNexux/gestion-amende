type DeliverySource = {
  data?: unknown;
  transmissionClient?: unknown;
  societesDestinataires?: string[];
  visibleClient?: boolean;
};

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

/** Never infer delivery from a visibility toggle, a prepared recipient or a notification. */
export function deliveryStatus(source: DeliverySource) {
  const data = record(source.transmissionClient ?? record(source.data).transmissionClient);
  const validDate = (value: unknown): value is string => typeof value === "string" && Number.isFinite(Date.parse(value));
  const history = Array.isArray(data.historique) ? data.historique : [];
  const historicDates = history.filter((entry): entry is { date: string; action: string } => !!entry && typeof entry === "object" && typeof entry.action === "string" && entry.action.startsWith("Transmis à ") && validDate(entry.date)).map(entry => entry.date).sort((a,b) => Date.parse(b)-Date.parse(a));
  const sentAt = validDate(data.transmisAt) ? data.transmisAt : historicDates[0] ?? null;
  const names = (values: unknown) => Array.isArray(values)
    ? [...new Set(values.filter((v): v is string => typeof v === "string" && !!v.trim()).map(v => v.trim()))] : [];
  const multiple = names(data.societes);
  const single = names([data.societe]);
  const targets = multiple.length ? multiple : single.length ? single : names(source.societesDestinataires);
  const sent = !!sentAt || targets.length > 0;
  const notifications = Array.isArray(data.notifications) ? data.notifications.map(record) : [];
  const failed = notifications.filter(n => n.status === "echec").length;
  const notified = notifications.filter(n => n.status === "envoye").length;
  return { sent, sentAt, targets, explicit:names(source.societesDestinataires).length>0, visible: source.visibleClient === true, failed, notified };
}

export const fineDeliveryStatus = deliveryStatus;
export type Delivery = ReturnType<typeof deliveryStatus>;
export function formatFineDeliveryDate(value: string) {
  return new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", dateStyle: "short", timeStyle: "short" }).format(new Date(value));
}
