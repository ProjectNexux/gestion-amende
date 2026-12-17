type ScanImport = {
  societe: string;
  messageId: string;
  fileName: string;
  status: string;
};

// Repeated imports of the same source part are one item; different parts remain visible.
export function distinctScanImports<T extends ScanImport>(scans: T[]): T[] {
  const entries = new Map<string, T>();
  const priority: Record<string, number> = { created: 4, processing: 3, analyzed: 2, received: 1, error: 0 };
  for (const scan of scans) {
    if(scan.status==='bundle_original')continue;
    const source = scan.messageId.replace(/-[a-f0-9]{8}$/i, "");
    const key = JSON.stringify([scan.societe, source, scan.fileName]);
    const existing = entries.get(key);
    if (!existing || (priority[scan.status] ?? 0) > (priority[existing.status] ?? 0)) entries.set(key, scan);
  }
  return [...entries.values()];
}

/** Pending imports must stay visible before and during automatic classification. */
export function scanNeedsReview(scan: { status: string; courrierId?: string | null; contraventionId?: string | null }) {
  return scan.status === "error" || (!scan.courrierId && !scan.contraventionId && ["received", "processing", "analyzed", "waiting_parts"].includes(scan.status));
}
