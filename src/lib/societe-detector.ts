export type SocieteCandidate = { nom: string; siren?:string|null; addressLine1?:string|null; postalCode?:string|null; siret?: string | null; tradeName?: string | null };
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
  if (addressed.length > 1) return {societe: null, method:'ambigu'};
  const identifiers = candidates.filter(candidate => candidate.siret && /^\d{14}$/.test(candidate.siret.replace(/\s/g,'')) && new RegExp(`(?:^|[^0-9])${candidate.siret.replace(/\s/g,'').split('').join('[ .]*')}(?:[^0-9]|$)`).test(text));
  for(const c of candidates){
    const siren=c.siren||c.siret?.replace(/\s/g,"").slice(0,9)
    if(siren&&/^\d{9}$/.test(siren)&&new RegExp("siren[ :]*"+siren.split("").join("[ .]*")+"(?![0-9])","i").test(text)&&!identifiers.includes(c))identifiers.push(c)
  }
  const addresses=candidates.filter(c=>c.addressLine1&&c.addressLine1.length>6&&c.postalCode&&mentions(normalized,c.addressLine1)&&normalized.includes(c.postalCode))
  const strong=new Set([...addresses,...identifiers,...addressed].map(c=>c.nom))
  if(strong.size>1)return {societe:null,method:"ambigu"}
  if(addressed.length===1)return {societe:addressed[0].nom,method:"destinataire"}
  if (identifiers.length === 1 && (matched.length === 0 || matched.every(candidate => candidate.nom === identifiers[0].nom))) return {societe:identifiers[0].nom,method:'siret'};
  if (matched.length === 1 && identifiers.every(candidate => candidate.nom === matched[0].nom)) return {societe:matched[0].nom,method:'nom'};
  return {societe:null,method: matched.length || identifiers.length ? 'ambigu':'inconnu'};
}

export function recognizeScanSociete(text: string, candidates: SocieteCandidate[], plateOwners: string[], fileName = ""): SocieteRecognition {
  const recognized = recognizeSociete(text, candidates);

  const owners = [...new Set(plateOwners)].filter(owner => candidates.some(candidate => candidate.nom === owner));
  if(owners.length>1||recognized.method==="ambigu"||owners.some(o=>recognized.societe&&o!==recognized.societe))return {societe:null,method:"ambigu"};
  if (recognized.method === "destinataire" || recognized.method === "siret") return recognized;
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
