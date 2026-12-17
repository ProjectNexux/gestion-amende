import { grade, type Entry } from "./rules";

// The queue uses the same identities as loadCentre. The dashboard only needs
// the scan keys and the delivery state it has already fetched for the inbox.
type Scan = { id: string; courrierId: string | null; contraventionId: string | null };
type InboxItem = { id: string; delivery: { sent: boolean; visible: boolean; explicit: boolean } };

export function scanKey(scan: Scan) {
  return scan.contraventionId || scan.courrierId || scan.id;
}

export function remainingScans(scans: Scan[], inbox: InboxItem[]) {
  const keys = new Set(scans.map(scanKey));
  for (const { id, delivery } of inbox) {
    // Suspended access still needs human intervention even after transmission.
    if (delivery.sent && !(delivery.visible && !delivery.explicit)) keys.delete(id);
  }
  return keys.size;
}

export function isWaiting(entry: Entry) {
  return grade(entry).stage !== "transmis";
}

export function firstBlocked(rows: Entry[]) {
  const blocked = rows.filter(r => grade(r).stage === "bloque");
  return blocked.find(r => r.urgent) ?? blocked[0];
}

