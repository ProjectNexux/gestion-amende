export type SocieteCandidate = { nom: string; siret?: string | null; tradeName?: string | null };
export type SocieteRecognition = { societe: string | null; method: 'siret' | 'destinataire' | 'nom' | 'immatriculation' | 'nom-fichier' | 'ambigu' | 'inconnu' };
function normalize(text: string) {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}
function mentions(text: string, name: string) {
  const words = normalize(name).split(' ').filter(Boolean);
  if (!words.length || words.join('').length < 3) return false;
  // Accept OCR spaces/hyphens within a company name, but never within another word.
  return new RegExp(`(?:^| )${words.join(' *')}(?: |$)`).test(text) ||
    new RegExp(`(?:^| )${words.join('').split('').join(' *')}(?: |$)`).test(text);
}
export function recognizeSociete(text: string, candidates: SocieteCandidate[]): SocieteRecognition {
  const normalized = normalize(text);
  const recipient = [...text.matchAll(/\b(?:destinataire|adress[ée]\s+[àa]|[àa]\s+l.attention\s+de|titulaire\s+du\s+certificat|redevable|d[ée]biteur)[ \t]*[:–-]?[ \t]*(?:\n[ \t]*)?([^\n]+)/gi)].map(match => match[1]).join('\n');
  const recipientText = normalize(recipient);
  const matched = candidates.filter(candidate => [candidate.nom, candidate.tradeName].some(name => name && mentions(normalized, name)));
  const addressed = matched.filter(candidate => [candidate.nom, candidate.tradeName].some(name => name && mentions(recipientText, name)));
  if (addressed.length === 1) return {societe: addressed[0].nom, method:'destinataire'};
  if (addressed.length > 1) return {societe: null, method:'ambigu'};
  const identifiers = candidates.filter(candidate => candidate.siret && /^\d{14}$/.test(candidate.siret.replace(/\s/g,'')) && new RegExp(`(?:^|[^0-9])${candidate.siret.replace(/\s/g,'').split('').join('[ .]*')}(?:[^0-9]|$)`).test(text));
  if (identifiers.length === 1 && (matched.length === 0 || matched.every(candidate => candidate.nom === identifiers[0].nom))) return {societe:identifiers[0].nom,method:'siret'};
  if (matched.length === 1 && identifiers.every(candidate => candidate.nom === matched[0].nom)) return {societe:matched[0].nom,method:'nom'};
  return {societe:null,method: matched.length || identifiers.length ? 'ambigu':'inconnu'};
}

export function recognizeScanSociete(text: string, candidates: SocieteCandidate[], plateOwners: string[], fileName = ""): SocieteRecognition {
  const recognized = recognizeSociete(text, candidates);
  if (recognized.method === "destinataire" || recognized.method === "siret") return recognized;
  const owners = [...new Set(plateOwners)].filter(owner => candidates.some(candidate => candidate.nom === owner));
  if (owners.length === 1) {
    if (recognized.societe && owners[0] !== recognized.societe) return { societe: null, method: "ambigu" };
    return { societe: owners[0], method: "immatriculation" };
  }
  if (recognized.method !== "inconnu") return recognized;
  const filename = recognizeSociete(fileName, candidates);
  return filename.societe ? { societe: filename.societe, method: "nom-fichier" } : recognized;
}
export function detectDestinataireSociete(text: string, societeNames: string[]): string | null {
  return recognizeSociete(text, societeNames.map(nom => ({nom}))).societe;
}
