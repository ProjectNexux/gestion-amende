// Dates civiles de Paris représentées à minuit UTC pour comparer des jours entiers,
// indépendamment du fuseau du serveur et des changements d'heure.
const paris = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit",
});
const DAY = 86_400_000;

export function parisDay(date: Date) {
  return Date.parse(paris.format(date) + "T00:00:00Z");
}

export function parseFrDate(value?: string | null) {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value?.trim() ?? "");
  if (!match) return null;
  const [, day, month, year] = match.map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date : null;
}

export function deadlineDays(date: Date, today: number) {
  return (date.getTime() - today) / DAY;
}

export function isFineOverdue(fine: { statutPaiement: string | null; dateLimitePaiement: string | null }, today: number) {
  const due = parseFrDate(fine.dateLimitePaiement);
  return fine.statutPaiement !== "Payé" && !!due && due.getTime() < today;
}

export function documentMetrics(rows: { receivedAt: Date; status: string; visible: boolean }[], period: string, today: number) {
  const monthly = period === "365";
  const size = monthly ? 12 : period === "30" ? 30 : 7;
  const current = new Date(today);
  const monthStart = (offset: number) => Date.UTC(current.getUTCFullYear(), current.getUTCMonth() + offset, 1);
  const bucketKey = (day: number) => {
    const date = new Date(day);
    return monthly ? Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1) : day;
  };
  const buckets = new Map<number, { label: string; recus: number; traites: number }>();
  const labels = new Intl.DateTimeFormat("fr-FR", {
    timeZone: "UTC", ...(monthly ? { month: "short", year: "2-digit" } : { day: "2-digit", month: "2-digit" }),
  });
  for (let offset = 1 - size; offset <= 0; offset++) {
    const key = monthly ? monthStart(offset) : today + offset * DAY;
    buckets.set(key, { label: labels.format(key), recus: 0, traites: 0 });
  }
  const start = monthStart(0);
  let thisMonth = 0;
  let visible = 0;
  for (const row of rows) {
    const day = parisDay(row.receivedAt);
    if (day >= start && day <= today) thisMonth++;
    const bucket = buckets.get(bucketKey(day));
    if (!bucket || day > today) continue;
    bucket.recus++;
    if (row.status === "traite") bucket.traites++;
    if (row.visible) visible++;
  }
  return { thisMonth, visible, activity: [...buckets.values()] };
}

export function outstandingAmounts(fines: { statutPaiement: string | null; montantAmende: number | null }[],
  balances: { status?: string; cents: number }[]) {
  const amounts = [
    ...fines.filter(f => f.statutPaiement !== "Payé").map(f => Math.round((f.montantAmende ?? 0) * 100)),
    ...balances.filter(b => b.status !== "Payé" && b.status !== "Remboursé").map(b => b.cents),
  ].filter(amount => Number.isFinite(amount) && amount > 0);
  return { count: amounts.length, cents: amounts.reduce((sum, amount) => sum + amount, 0) };
}
