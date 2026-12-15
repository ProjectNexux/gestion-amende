export const COURRIER_TREATMENT_FILTERS = [
  { value: 'tous', label: 'Tous' },
  { value: 'non-traite', label: 'Non traités' },
  { value: 'partiel', label: 'Partiellement traités' },
  { value: 'traite', label: 'Traités' },
] as const;
export type CourrierTreatment = 'non-traite' | 'partiel' | 'traite';
function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function normalized(value: unknown) {
  return typeof value === 'string' ? value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim() : '';
}
/** Explicit business status takes precedence over sharing or forwarding. */
export function courrierTreatment(item: { data: unknown; sinistre?: { statut: string } | null }): CourrierTreatment {
  const data = record(item.data);
  if (typeof record(data.documentReview).completedAt === "string") return 'traite';
  const status = normalized(item.sinistre?.statut || data.statut || data.statutPaiement);
  if (['traite', 'archive', 'clos', 'cloture', 'termine', 'paye', 'rembourse'].includes(status)) return 'traite';
  if (status.includes('partiel') || ['vu', 'en cours', 'en attente de documents', 'en attente assurance', 'expertise', 'indemnisation en attente', 'paiement en attente'].includes(status)) return 'partiel';
  if (status) return 'non-traite';
  const forward = record(data.forward);
  if (forward.statut === 'Envoyé') return 'traite';
  if (forward.statut === "En cours d'envoi") return 'partiel';
  // A shared document remains processed even when an optional email notification fails.
  const transmission = record(data.transmissionClient);
  if (typeof transmission.transmisAt === 'string' && transmission.transmisAt) return 'traite';
  return 'non-traite';
}
export function courrierTreatmentLabel(status: CourrierTreatment) {
  return status === 'traite' ? 'Traité' : status === 'partiel' ? 'Partiellement traité' : 'Non traité';
}
