/**
 * Parseur d'avis de contravention français.
 * Extrait les champs depuis du texte brut OCR (Tesseract).
 *
 * Cible : avis ANTAI / amendes papier (excès vitesse, stationnement, péage, feu rouge, etc.)
 */

export type ParsedFine = {
  numAvis?: string;
  dateAvis?: string;
  echeanceSource?: string;
  dateReceptionAvis?: string; // dd/mm/yyyy (date de l'avis / réception)
  dateInfraction?: string; // dd/mm/yyyy
  heureInfraction?: string; // HH:MM
  immatriculation?: string;
  immatriculationRaw?: string;
  immatriculationSuggestions?: string[];
  natureInfraction?: string;
  lieuInfraction?: string;
  vitesseConstatee?: number;
  vitesseAutorisee?: number;
  montantAmende?: number;
  dateLimitePaiement?: string;
  pointsRetires?: number;
  vitesseRetenue?: number;
  montantMinore?: number;
  montantMajore?: number;
  numeroTelepaiement?: string;
  cleTelepaiement?: string;
};

// Normalise les caractères OCR (O→0, l→1, etc. sur les zones numériques)
function normalize(s: string) {
  return s
    .replace(/[’‘]/g, "'")
    .replace(/\u00A0/g, " ")
    .replace(/[\r\t]+/g, " ")
    .replace(/ +/g, " ");
}

const reImmat = /([A-Z]{2})[\s\-–—·.]{0,2}(\d{3})[\s\-–—·.]{0,2}([A-Z]{2})/gi;
const reTelepaiement = /(?:n[°ºo]?\s*de\s*)?t[ée]l[ée]paiement\s*[:#]?\s*([0-9\s]{8,24})/i;
const reCleTelepaiement = /\bcl[ée]\s*[:#]?\s*(\d{2,3})\b/i;

const natures: { pattern: RegExp; label: string }[] = [
  { pattern: /exc[èe]s\s+de\s+vitesse[^.\n]*(?:<\s*5\s*km)/i, label: "Excès de vitesse < 5 km/h" },
  { pattern: /exc[èe]s\s+de\s+vitesse[^.\n]*(?:<\s*20\s*km)/i, label: "Excès de vitesse < 20 km/h" },
  { pattern: /exc[èe]s\s+de\s+vitesse[^.\n]*(?:20\s*-\s*30)/i, label: "Excès de vitesse 20-30 km/h" },
  { pattern: /exc[èe]s\s+de\s+vitesse/i, label: "Excès de vitesse" },
  { pattern: /d[ée]passement\s+(?:de\s+)?la\s+vitesse\s+maximale/i, label: "Excès de vitesse" },
  { pattern: /vitesse\s+sup[ée]rieure/i, label: "Excès de vitesse" },
  { pattern: /stationnement\s+(?:tr[èe]s\s+)?g[êe]nant/i, label: "Stationnement gênant" },
  { pattern: /stationnement\s+(?:interdit|abusif|irr[ée]gulier)/i, label: "Stationnement interdit" },
  { pattern: /arr[êe]t\s+(?:ou\s+stationnement|interdit)/i, label: "Arrêt ou stationnement interdit" },
  { pattern: /feu\s+rouge/i, label: "Franchissement d'un feu rouge" },
  { pattern: /signal(?:isation)?\s+(?:d[''']?arr[êe]t|stop)/i, label: "Non-respect d'un stop" },
  { pattern: /ligne\s+continue/i, label: "Franchissement d'une ligne continue" },
  { pattern: /non[-\s]paiement\s+du\s+p[ée]age|refus.*p[ée]age/i, label: "Non-paiement du péage" },
  { pattern: /voie\s+r[ée]serv[ée]e/i, label: "Circulation sur voie réservée" },
  { pattern: /plaque.*illisible/i, label: "Plaque d'immatriculation illisible" },
  { pattern: /non\s+d[ée]signation/i, label: "Non désignation d'une personne physique" },
  { pattern: /usage[^.\n]{0,35}t[ée]l[ée]phone|t[ée]l[ée]phone[^.\n]{0,35}(?:main|conduis)|portable\s+(?:en\s+)?main/i, label: "Usage du téléphone au volant" },
  { pattern: /ceinture\s+de\s+s[ée]curit[ée]/i, label: "Non-port de la ceinture" },
  { pattern: /distance\s+(?:de\s+)?s[ée]curit[ée]/i, label: "Non-respect des distances de sécurité" },
  { pattern: /sens\s+interdit/i, label: "Circulation en sens interdit" },
  { pattern: /priorit[ée]/i, label: "Non-respect de la priorité" },
  { pattern: /d[ée]passement\s+dangereux/i, label: "Dépassement dangereux" },
  { pattern: /contr[ôo]le\s+technique/i, label: "Défaut de contrôle technique" },
  { pattern: /assurance/i, label: "Défaut d'assurance" },
];

// Phrases parasites souvent captées par OCR au lieu de la vraie infraction
const NATURE_NOISE = [
  /personne\s+morale/i,
  /repr[ée]sentant.*l[ée]gal/i,
  /titulaire\s+du\s+certificat/i,
  /avec\s+un\s+v[ée]hicule\s+de/i,
  /est\s+redevable/i,
  /vous\s+[êe]tes\s+(?:pri[ée]|invit[ée])/i,
  /amende\s+forfaitaire/i,
  /pr[ée]vu\s+(?:par|et\s+r[ée]prim[ée])/i,
];

// Mots qui ressemblent au format AA-000-AA mais ne sont PAS des plaques
const IMMAT_BLACKLIST = new Set([
  "PV", "ID", "OK", "KO", "AN", "PM",
]);

// Confusions OCR fréquentes : lettre <-> chiffre / lettre <-> lettre
const OCR_LETTER_EQUIV: Record<string, string[]> = {
  E: ["F", "T", "L", "B"],
  F: ["E", "P", "T"],
  T: ["E", "F", "I", "L", "7"],
  B: ["E", "8", "R", "P"],
  D: ["O", "Q", "P", "H"],
  H: ["N", "M", "K", "D", "R"],
  M: ["N", "H", "W"],
  N: ["M", "H", "R"],
  O: ["Q", "D", "0", "C", "G"],
  Q: ["O", "D", "0"],
  R: ["B", "P", "H", "K"],
  G: ["C", "O", "Q", "6"],
  C: ["G", "O", "Q"],
  I: ["1", "L", "T"],
  L: ["I", "T", "1"],
  S: ["5", "8"],
  Z: ["2", "7"],
  U: ["V", "Y"],
  V: ["U", "Y", "W"],
  W: ["V", "M"],
  K: ["H", "R", "X"],
  X: ["K", "Y"],
  Y: ["V", "X", "U"],
  A: ["4", "R"],
  P: ["R", "F", "B"],
  J: ["I", "1", "L"],
};
const OCR_DIGIT_EQUIV: Record<string, string[]> = {
  "0": ["O", "Q", "D", "8"],
  "1": ["I", "L", "T", "7"],
  "2": ["Z", "7"],
  "3": ["8", "5"],
  "4": ["A", "9"],
  "5": ["S", "3", "6"],
  "6": ["G", "5", "8", "0"],
  "7": ["T", "1", "Z"],
  "8": ["B", "3", "0", "6"],
  "9": ["4", "0"],
};

/** Distance pondérée tenant compte des confusions OCR. */
function ocrDistance(a: string, b: string): number {
  if (a.length !== b.length) return Math.abs(a.length - b.length) + 5;
  let d = 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i] === b[i]) continue;
    const isDigit = /\d/.test(a[i]) || /\d/.test(b[i]);
    const equiv = isDigit ? OCR_DIGIT_EQUIV : OCR_LETTER_EQUIV;
    const list = equiv[a[i]] ?? [];
    d += list.includes(b[i]) ? 0.5 : 1;
  }
  return d;
}

/** Retourne la plaque connue la plus proche + alternatives ordonnées. */
export function rankKnownPlates(candidate: string, known: string[]): { plate: string; score: number }[] {
  const norm = candidate.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return known
    .map((k) => ({ plate: k, score: ocrDistance(norm, k.toUpperCase().replace(/[^A-Z0-9]/g, "")) }))
    .sort((a, b) => a.score - b.score);
}

/**
 * Renvoie la plaque connue la plus proche si la confiance est suffisante.
 * - score ≤2  : confiance élevée, on accepte
 * - score ≤4  : on accepte uniquement si le 2ᵉ candidat est ≥2 plus loin (gain d'au moins 2)
 * - sinon       : on garde le candidat brut
 */
export function snapToKnownPlate(candidate: string, known: string[]): string {
  if (!known.length) return candidate;
  const ranked = rankKnownPlates(candidate, known);
  const best = ranked[0];
  const second = ranked[1];
  if (!best) return candidate;
  if (best.score <= 2) return best.plate;
  if (best.score <= 4 && second && second.score - best.score >= 2) return best.plate;
  return candidate;
}

function normalizeImmat(a: string, b: string, c: string): string {
  return `${a.toUpperCase()}-${b}-${c.toUpperCase()}`;
}

/** Exported for reuse by the manual-import certificat-d'immatriculation classification (document-import.ts). */
export function findImmat(text: string): string | undefined {
  // 1) près d'un mot-clé prioritaire
  const labeled = text.match(
    /(?:immatriculation|plaque|v[ée]hicule)[^A-Z0-9]{0,12}([A-Z]{2})[\s\-–—·.]{0,2}(\d{3})[\s\-–—·.]{0,2}([A-Z]{2})/i,
  );
  if (labeled) return normalizeImmat(labeled[1], labeled[2], labeled[3]);

  // 2) sinon, on parcourt toutes les occurrences et on garde la 1ère qui n'est pas blacklistée
  for (const m of text.matchAll(reImmat)) {
    const a = m[1].toUpperCase();
    const c = m[3].toUpperCase();
    if (IMMAT_BLACKLIST.has(a)) continue;
    // évite "PV-2024-XX" : le bloc central est typiquement 3 chiffres, donc OK,
    // mais on saute si le contexte avant contient "PV"/"dossier"/"avis"
    const start = m.index ?? 0;
    const before = text.slice(Math.max(0, start - 20), start).toLowerCase();
    if (/\b(pv|dossier|avis|n[°ºo])\b[^a-z0-9]{0,5}$/i.test(before)) continue;
    return normalizeImmat(a, m[2], c);
  }
  return undefined;
}

const DATE_VALUE = "(\\d{1,2}\\s*[/.-]\\s*\\d{1,2}\\s*[/.-]\\s*\\d{4})";

function validFrenchDate(value?: string) {
  if (!value) return undefined;
  const [day, month, year] = value.replace(/\s/g, "").split(/[/.-]/).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return undefined;
  return [String(day).padStart(2, "0"), String(month).padStart(2, "0"), year].join("/");
}

function findNoticeNumber(text: string) {
  const labels = /(?:\b(?:n\s*[°ºo.]|num[ée]ro)\s*(?:de\s+l[' ]\s*|d[' ]\s*)?avis(?:\s+de\s+contravention)?\b|\bavis(?:\s+de\s+contravention)?\s+(?:n\s*[°ºo.]|num[ée]ro))/gi;
  const values = new Set<string>();
  const ocrDigits: Record<string, string> = { O: "0", I: "1", L: "1", S: "5", B: "8", Z: "2" };
  for (const match of text.matchAll(labels)) {
    const tail = text.slice(match.index + match[0].length);
    const value = tail.match(/^[ \t:;#=-]*(?:\n[ \t]*)?([0-9OILSBZ][0-9OILSBZ -]{6,30})(?=$|[^a-z0-9])/i)?.[1]?.trim();
    if (!value) continue;
    const compact = value.replace(/[ -]/g, "").toUpperCase();
    if (compact.length < 8 || compact.length > 14 || (compact.match(/[A-Z]/g)?.length ?? 0) > 2) continue;
    values.add(compact.replace(/[OILSBZ]/g, (letter) => ocrDigits[letter]));
  }
  return values.size === 1 ? values.values().next().value : undefined;
}

export function parseFine(rawText: string, knownPlates: string[] = []): ParsedFine {
  const text = normalize(rawText).replace(/\|/g, " ");
  const lower = text.toLowerCase();
  const result: ParsedFine = {};

  // Cas ANTAI / carte de paiement : "Date de l'avis"
  const dateAvis = text.match(new RegExp("date\\s+(?:de\\s+l[' ]\\s*|d[' ]\\s*)avis(?:\\s+de\\s+contravention)?[ :]*\\s*" + DATE_VALUE, "i"));
  result.dateAvis = result.dateReceptionAvis = validFrenchDate(dateAvis?.[1]);

  // Immatriculation : on cherche d'abord près d'un mot-clé, puis dans tout le texte.
  const detected = findImmat(text);
  if (detected) {
    const snapped = snapToKnownPlate(detected, knownPlates);
    result.immatriculation = snapped;
    result.immatriculationRaw = detected;
    if (snapped === detected && knownPlates.length) {
      // Aucun match fiable : propose les 3 plus proches
      result.immatriculationSuggestions = rankKnownPlates(detected, knownPlates)
        .slice(0, 3)
        .map((r) => r.plate);
    }
  }

  const dateLabels = [
    "date\\s*(?:[/&]\\s*heure\\s*)?(?:de\\s+l[' ]\\s*|de\\s+|d[' ]\\s*)?(?:infraction|constatation)\\b[ :–-]*\\s*(?:le\\s+)?",
    "\\b(?:constat[ée]e?|commis[e]?)\\s*(?:le\\s+)?[ :–-]*",
    "\\b(?:infraction|faits|commis[e]?)[^\\n]{0,50}?\\ble\\s+",
  ];
  for (const label of dateLabels) {
    const match = text.match(new RegExp(label + DATE_VALUE, "i"));
    const date = validFrenchDate(match?.[1]);
    if (date) {
      result.dateInfraction = date;
      const time = text.slice(match!.index! + match![0].length).match(/^[ \t]*(?:[àa][ \t]+)?(\d{1,2})[hH:](\d{2})/);
      if (time && Number(time[1]) < 24 && Number(time[2]) < 60) result.heureInfraction = time[1].padStart(2, "0") + "h" + time[2];
      break;
    }
  }

  // Date limite paiement
  const dlim = text.match(/(?:limite|avant le|paiement avant)[^\d]{0,30}(\d{2}[\/.-]\d{2}[\/.-]\d{4})/i);
  if (dlim) result.dateLimitePaiement = validFrenchDate(dlim[1]);

  // Read labelled values; generic speed thresholds and service opening hours are not offence data.
  const time = text.match(/heure\s+(?:de\s+l['']?\s*)?(?:infraction)?[^\d\n]{0,15}(\d{1,2})[hH:](\d{2})/i)
    ?? text.match(/(?:infraction|constat[ée]e?|commis[e]?)[^\n]{0,100}?(\d{1,2})[hH:](\d{2})/i);
  if (!result.heureInfraction && time && Number(time[1]) < 24 && Number(time[2]) < 60) result.heureInfraction = `${time[1].padStart(2, "0")}h${time[2]}`;

  const amount = (pattern: RegExp) => {
    const match = text.match(pattern);
    if (!match) return undefined;
    const n = Number(match[1].replace(/[ .]/g, "").replace(",", "."));
    return Number.isFinite(n) && n >= 0 ? n : undefined;
  };
  result.montantMinore = amount(/(?:amende\s+(?:forfaitaire\s+)?minor[ée]e?|montant\s+minor[ée])[^\d\n]{0,20}(\d[\d .,]*)\s*(?:€|euros?|EUR)/i);
  result.montantMajore = amount(/(?:amende\s+(?:forfaitaire\s+)?major[ée]e?|montant\s+major[ée])[^\d\n]{0,20}(\d[\d .,]*)\s*(?:€|euros?|EUR)/i);
  result.montantAmende = amount(/(?:amende\s+forfaitaire(?!\s+(?:minor|major))|montant\s+(?:de\s+l['']?amende|[àa]\s+payer)|montant\s+forfaitaire)[^\d]{0,100}(\d[\d .,]*)\s*(?:€|euros?|EUR)/i);
  if (result.montantAmende === undefined) {
    const amounts = [...text.matchAll(/(\d{1,4}(?:[ .,]\d{3})*(?:[,.]\d{2})?)\s*(?:€|euros?|EUR)(?![a-z])/gi)];
    if (amounts.length === 1 && result.montantMinore === undefined && result.montantMajore === undefined) {
      result.montantAmende = Number(amounts[0][1].replace(/[ .]/g, "").replace(",", "."));
    }
  }
  const speed = (label: string) => {
    const m = text.match(new RegExp(`vitesse\\s+(?:${label})[^\\d\\n]{0,25}(\\d{1,3})\\s*km\\/?h`, "i"));
    return m ? Number(m[1]) : undefined;
  };
  result.vitesseConstatee = speed("constat[ée]e|mesur[ée]e|enregistr[ée]e");
  result.vitesseAutorisee = speed("(?:maximale\\s+)?autoris[ée]e|limit[ée]e");
  result.vitesseRetenue = speed("retenue");
  const points = text.match(/(?:retrait|perte)\s+(?:de\s+)?(\d{1,2})\s*points?|points?\s+retir[ée]s?\s*[:=-]?\s*(\d{1,2})/i);
  if (points && Number(points[1] ?? points[2]) <= 12) result.pointsRetires = Number(points[1] ?? points[2]);
  if (/(?:aucun\s+(?:retrait\s+de\s+)?point|pas\s+de\s+retrait\s+de\s+points?|retrait\s+de\s+0\s+point)/i.test(text)) result.pointsRetires = 0;

  const labelledNature = text.match(/\b(?:nature|description|libell[ée])\s+de\s+l['’]\s*infraction[ \t:–-]*(?:\n[ \t]*)?([^\n]{6,240})/i)?.[1]?.trim();
  if (labelledNature && !NATURE_NOISE.some(noise => noise.test(labelledNature)) && !/^(?:date|heure|lieu|avis|immatriculation)\b/i.test(labelledNature)) {
    result.natureInfraction = labelledNature.split(/\s+(?:pr[ée]vue\s+par|date\s*\/\s*heure)\b/i)[0].trim();
  }

  // Use document-wide keywords only when the labelled offence is unavailable.
  for (const n of natures) {
    if (result.natureInfraction) break;
    if (n.pattern.test(lower)) {
      result.natureInfraction = n.label;
      break;
    }
  }

  // Fallback : chercher la ligne contenant "infraction", "contravention" ou "article" avec le libellé réel
  if (!result.natureInfraction) {
    const naturePatterns = [
      /(?:infraction|contravention)\s*[:\-–]?\s*([^\n]{10,120})/i,
      /(?:nature|motif)\s*[:\-–]?\s*([^\n]{10,120})/i,
      /(?:article\s+R?\d[\d\-\.]*[^\n]{0,10})\s*[:\-–]?\s*([^\n]{10,100})/i,
    ];
    for (const re of naturePatterns) {
      const m = text.match(re);
      if (m) {
        let candidate = m[1].trim();
        // Nettoyer : couper après un point ou un retour
        candidate = candidate.split(/[.\n]/)[0].trim();
        // Vérifier que ce n'est pas du bruit
        const isNoise = NATURE_NOISE.some((noise) => noise.test(candidate));
        if (!isNoise && candidate.length > 5 && candidate.length < 120) {
          result.natureInfraction = candidate;
          break;
        }
      }
    }
  }

  // Dernier recours : chercher un article du code de la route
  if (!result.natureInfraction) {
    const articleMatch = text.match(/(?:article|art\.?)\s+(R?\.?\s*\d[\d\-\.]*(?:\s*(?:du\s+)?(?:code|CR|C\.?\s*route))?[^\n]{0,60})/i);
    if (articleMatch) {
      const candidate = articleMatch[1].trim().split(/[.\n]/)[0].trim();
      const isNoise = NATURE_NOISE.some((noise) => noise.test(candidate));
      if (!isNoise && candidate.length > 3) {
        result.natureInfraction = `Art. ${candidate}`;
      }
    }
  }

  const description = text.match(/description\s+de\s+l['']?infraction[^\n]*\n([\s\S]{10,400}?)(?:[-_\s]*pr[ée]vue\s+par|date\s*\/\s*heure|identification\s+du)/i);
  if (description) {
    const value = description[1].replace(/\s+/g, " ").trim();
    if (value.length >= 10 && value.length <= 240) result.natureInfraction = value;
  }
  if (!result.dateLimitePaiement) {
    const period = text.match(/si\s+vous\s+ne\s+payez[\s\S]{0,90}?(\d{1,3})\s+jours\s+[àa]\s+compter\s+du\s+(\d{2})[\/.-](\d{2})[\/.-](\d{4})/i);
    if (period && Number(period[1]) > 0 && Number(period[1]) <= 365) {
      const base = new Date(Date.UTC(Number(period[4]), Number(period[3]) - 1, Number(period[2])));
      if (base.getUTCDate() === Number(period[2]) && base.getUTCMonth() === Number(period[3]) - 1) {
        base.setUTCDate(base.getUTCDate() + Number(period[1]));
        result.dateLimitePaiement = `${String(base.getUTCDate()).padStart(2, "0")}/${String(base.getUTCMonth()+1).padStart(2, "0")}/${base.getUTCFullYear()}`;
        result.echeanceSource = `${period[1]} jours à compter du ${period[2]}/${period[3]}/${period[4]}, indiqué sur l’avis`;
      }
    }
  }

  // Notice and payment references are distinct; never substitute a random long number.
  result.numAvis = findNoticeNumber(text);
  const payment = text.match(reTelepaiement);
  if (payment) result.numeroTelepaiement = payment[1].replace(/\s/g, "");
  const paymentKey = text.match(reCleTelepaiement);
  if (paymentKey) result.cleTelepaiement = paymentKey[1];

  // Lieu : ligne contenant "lieu" ou "commise" ou route nationale/autoroute
  const lieuPatterns = [
    /(?:lieu\s+(?:de\s+l[''']?)?(?:infraction|commission))[^A-Za-z0-9]{1,5}([^\n]{5,80})/i,
    /(?:commise\s+[àa]|commise\s+sur|commise)[^A-Za-z0-9]{1,5}([^\n]{5,80})/i,
    /(?:lieu)[^A-Za-z0-9]{1,5}([^\n]{5,80})/i,
  ];
  for (const re of lieuPatterns) {
    const m = text.match(re);
    if (m) {
      let candidate = m[1].trim().split(/\s{2,}/)[0];
      const following = text.slice((m.index ?? 0) + m[0].length).split("\n")[1]?.replace(/^[.\s]+/, "").trim();
      if (following && /^[A-ZÀ-Ü][A-ZÀ-Ü ()\d'’,-]{2,50}$/.test(following) && !/^(DATE|HEURE|MONTANT|VITESSE|NATURE|IDENTIFICATION)\b/.test(following)) candidate += `, ${following}`;
      const isNoise = NATURE_NOISE.some((noise) => noise.test(candidate));
      if (!isNoise && candidate.length > 3) {
        result.lieuInfraction = candidate;
        break;
      }
    }
  }
  if (!result.lieuInfraction) {
    const routeM = text.match(/\b(A\d{1,3}|N\d{1,3}|D\d{1,3}|RD\d{1,3}|RN\d{1,3})\b[^\n]{0,80}/);
    if (routeM) result.lieuInfraction = routeM[0].trim();
  }

  return result;
}
