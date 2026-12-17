export const statuses = { new: "Nouveau", progress: "En cours", resolved: "Résolu", closed: "Fermé" } as const;
export const severities = { blocking: "Bloquant", annoying: "Gênant", minor: "Mineur" } as const;
export const maxBytes = 3 * 1024 * 1024;
export const imageTypes = ["image/png", "image/jpeg", "image/webp"];
export type Status = keyof typeof statuses;
export type Severity = keyof typeof severities;
export type TicketRow = { number: number; title: string; createdAt: string; severity: Severity; status: Status;
  author?: { prenom: string; nom: string }; company?: { nom: string } };
export type Ticket = TicketRow & { description: string; page: string; browser: string; viewport: string; image: { mime: string } | null;
  events: { id: string; createdAt: string; body: string; kind: "created" | "reply" | "status"; support: boolean }[];
  unread: string[]; own: boolean };
export type Alert = { eventId: string; createdAt: string; readAt: string | null;
  event: { kind: string; ticket: { number: number; title: string } } };
export type Preferences = { pinned: boolean; theme: string; accent: string };
export const endpoint = "/api/client/support";

// No URLs, queries, dynamic object identifiers, user-supplied path segments or fragments.
const routes = new Set("admin scans lot traitement verifier pret bloque transmis lots scanners tous clients organisation plateforme comptabilite factures impots documents-clients courriers a-transmettre mise-en-demeure retards-paiement urssaf certificats-immatriculation sinistres pub contraventions scan nouveau modifier guide-infractions conducteurs vehicules aide client documents-envoyes favoris profil".split(" "));
export function pageContext(path: string) {
  return "/" + path.split(/[?#]/,1)[0].split("/").filter(Boolean).slice(0,5).map(segment => routes.has(segment) ? segment : "fiche").join("/");
}
export function browserFamily(ua: string) {
  if (/Edg[A-Za-z]*\//.test(ua)) return "Edge";
  if (/OPR\//.test(ua)) return "Opera";
  if (/Firefox|FxiOS/.test(ua)) return "Firefox";
  if (/Chrome|CriOS/.test(ua)) return "Chrome";
  return /Safari/.test(ua) ? "Safari" : "Autre";
}
export function sensitive(text: string) {
  const credential = /(?:mot de passe|password|token|secret|cookie|api[_ -]?key|cl[ée] api|authorization|code[ _-]?(?:d['’])?acc[eè]s)\s*(?:[:=]|\best\b|\bis\b)\s*\S/i;
  const token = /bearer\s+\S+|sk-[A-Za-z0-9_-]{18,}|eyJ[\w-]+\.[\w-]+\.[\w-]+|-----BEGIN [\w ]*PRIVATE KEY-----/i;
  const link = /https?:\/\/\S*[?#@]\S+|(?:^|[\s/?&])(?:token|access_token|key|auth|api_key|session|code)=[^\s]+/i;
  return credential.test(text) || token.test(text) || link.test(text);
}

