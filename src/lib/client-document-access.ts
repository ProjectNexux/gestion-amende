/** Explicit recipients grant portal access. Empty lists preserve historical single-company shares. */
export function clientDocumentFilter(societe: string) {
  return {
    visibleClient: true,
    OR: [
      { societesDestinataires: { has: societe } },
      { societesDestinataires: { isEmpty: true }, societe },
    ],
  };
}

export function transmissionTargets(target: string | string[]): string[] {
  const targets = [...new Set((Array.isArray(target) ? target : [target]).map((s) => s.trim()).filter(Boolean))];
  if (!targets.length) throw new Error("Choisissez au moins une société destinataire.");
  return targets;
}
