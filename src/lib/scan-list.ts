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
    const source = scan.messageId.replace(/-[a-f0-9]{8}$/i, "");
    const key = JSON.stringify([scan.societe, source, scan.fileName]);
    const existing = entries.get(key);
    if (!existing || (priority[scan.status] ?? 0) > (priority[existing.status] ?? 0)) entries.set(key, scan);
  }
  return [...entries.values()];
}
