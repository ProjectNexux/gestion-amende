/** Recheck read mail too: opening Gmail must never hide a printer attachment. */
export function intakeMessageUids(unseen: number[] | false, recent: number[] | false, limit: number): number[] {
  const size = Number.isFinite(limit) ? Math.max(1, Math.floor(limit)) : 20;
  return [...new Set([...(unseen || []).slice(0, size), ...(recent || []).slice(-size)])];
}
