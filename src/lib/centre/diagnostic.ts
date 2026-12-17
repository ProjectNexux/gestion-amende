import { grade, type Entry } from "@/lib/centre/rules"
import { parisDay } from "@/lib/dashboard-metrics"

export const evidenceLabels = {
  absent: "Sans trace d’analyse IA",
  failed: "Analyse indisponible",
  preview: "Aperçu IA seul",
  review: "Proposition à contrôler",
  matched: "IA concordante",
} as const
export type Evidence = keyof typeof evidenceLabels
export function evidence(r: Entry): Evidence {
  if (r.analysisFailed) return "failed"
  if (!r.ai?.trim()) return r.hasPreview ? "preview" : "absent"
  if (r.ai.startsWith("Analyse indisponible")) return "failed"
  return r.aiAgrees ? "matched" : "review"
}
export function readyToReview(r: Entry) {
  return grade(r).stage === "verifier" && r.kind !== "scan" && !r.pending && r.complete &&
    !r.verified && !r.conflict && !r.historyConflict && !r.duplicate && !r.visible && !r.sent &&
    ["absent", "failed"].includes(evidence(r))
}
export function windowFor(r: Entry, today: number) {
  const d = parisDay(new Date(r.received))
  return d === today ? "jour" : d < today ? "avant" : "futur"
}
export function queueReport(rows: Entry[], today: number) {
  const traces: Record<Evidence, number> = { absent: 0, failed: 0, preview: 0, review: 0, matched: 0 }
  const origins = { mail: 0, manuel: 0, other: 0 }
  let latestMail = "", latestManual = ""
  const reasons = new Map<string, number>()
  let total = 0, ready = 0, received = 0, previous = 0, unassigned = 0, missingRead = 0, unreadable = 0, verified = 0
  for (const r of rows) {
    const {stage, reason} = grade(r)
    if (stage === "transmis") continue
    origins[r.origin ?? "other"]++
    if (r.origin === "mail" && r.received > latestMail) latestMail = r.received
    if (r.origin === "manuel" && r.received > latestManual) latestManual = r.received
    traces[evidence(r)]++
    total++
    if (stage === "pret") {
      ready++
      if (r.verified) verified++
    } else reasons.set(reason, (reasons.get(reason) ?? 0) + 1)
    if (!r.active) unassigned++
    if (reason === "Contenu du courrier à confirmer") {
      if (r.readable === false) unreadable++
      else if (r.readable === undefined) missingRead++
    }
    const age = windowFor(r, today)
    if (age === "jour") received++
    if (age === "avant") previous++
  }
  return { origins, latestMail, latestManual, total, ready, verified, received, previous, unassigned, missingRead, unreadable, traces,
    reasons: Array.from(reasons).sort((a,b) => b[1] - a[1]) }
}
