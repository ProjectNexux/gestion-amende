import { intakeMessageUids } from "@/lib/email-intake-uids";
import { createHash } from "crypto";
import { prisma } from "@/lib/prisma";
import { classifyDocument } from "@/lib/document-classifier";
import { PDFDocument } from "pdf-lib";

const ALLOWED_MIMES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/jpg",
  "image/png",
]);

const MAX_FILE_SIZE = parseInt(process.env.SCAN_EMAIL_MAX_SIZE_MB ?? "25", 10) * 1024 * 1024;
// Previously ignored images in the IMAP read-mail lookback must not be backfilled.
const SMALL_IMAGE_ROLLOUT = Date.parse("2026-12-16T12:17:43Z");
const PDF_SPLIT_ENABLED = process.env.SCAN_PDF_SPLIT_ENABLED !== "false";
const PDF_SPLIT_MIN_PAGES = Math.max(2, parseInt(process.env.SCAN_PDF_SPLIT_MIN_PAGES ?? "3", 10));
const PDF_SPLIT_MAX_CHUNKS = Math.max(2, parseInt(process.env.SCAN_PDF_SPLIT_MAX_CHUNKS ?? "12", 10));
const RECENT_LOOKBACK_HOURS = Math.max(1, parseInt(process.env.SCAN_EMAIL_RECENT_LOOKBACK_HOURS ?? "168", 10));
const RECENT_FALLBACK_MAX_MESSAGES = Math.max(5, parseInt(process.env.SCAN_EMAIL_RECENT_MAX_MESSAGES ?? "20", 10));

function log(msg: string) { console.log(`[EMAIL-SCAN] ${msg}`); }
function logError(msg: string) { console.error(`[EMAIL-SCAN] ${msg}`); }

type Attachment = {
  filename: string;
  contentType: string;
  content: Buffer;
  embedded?: boolean;
  splitFromPage?: number;
  splitToPage?: number;
  splitIndex?: number;
  splitTotal?: number;
};

// Size alone cannot distinguish a scan from a signature. Keep attachments and
// unnamed/ambiguous inline scans, including those referenced in the HTML body.
export function isMailDecoration(att: Pick<Attachment,"filename"|"embedded">) {
  return att.embedded === true && /(?:^|[-_. ])(?:logo|signature|spacer|pixel|banner|facebook|instagram|linkedin|twitter)\d*(?:[-_. ]|$)/i.test(att.filename);
}

type PageRange = { from: number; to: number };

function sanitizeFilename(name: string): string {
  return name.replace(/[^\w.\-]/g, "_").slice(0, 200);
}

function fileHash(data: Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}

function detectMimeFromBytes(data: Buffer): string | null {
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return "image/jpeg";
  if (data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47) return "image/png";
  if (data[0] === 0x25 && data[1] === 0x50 && data[2] === 0x44 && data[3] === 0x46) return "application/pdf";
  return null;
}

function extractPrimaryEmail(addresses: string): string {
  const match = addresses.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  return (match?.[0] ?? addresses).trim();
}

async function findSocieteInsensitive(name: string): Promise<string | null> {
  const soc = await prisma.societe.findFirst({
    where: { nom: { equals: name, mode: "insensitive" } },
    select: { nom: true },
  });
  return soc?.nom ?? null;
}

function normalizeText(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function meaningfulLength(text: string): number {
  return text.replace(/\s+/g, "").length;
}

function getTextHead(text: string, max = 280): string {
  return normalizeText(text).slice(0, max);
}

const NEW_DOC_HEADER_HINTS = [
  /avis\s+de\s+contravention/i,
  /mise\s+en\s+demeure/i,
  /facture\s+n[°ºo]?/i,
  /certificat\s+d[''’]immatriculation/i,
  /carte\s+nationale\s+d[''’]identit[ée]/i,
  /permis\s+de\s+conduire/i,
  /d[ée]claration\s+de\s+sinistre/i,
  /objet\s*:/i,
];

const CONTINUATION_HINTS = [
  /^page\s*\d+\s*[/\\-]\s*\d+/i,
  /\bannexe\b/i,
  /\bsuite\b/i,
  /\bverso\b/i,
];

function hasNewDocumentHeader(text: string): boolean {
  const head = getTextHead(text, 220);
  return NEW_DOC_HEADER_HINTS.some((re) => re.test(head));
}

function looksLikeContinuation(text: string): boolean {
  const head = getTextHead(text, 140);
  return CONTINUATION_HINTS.some((re) => re.test(head));
}

function shouldStartNewChunk(previousPageText: string, currentPageText: string): boolean {
  const prevMeaningful = meaningfulLength(previousPageText);
  const currMeaningful = meaningfulLength(currentPageText);

  if (currMeaningful < 60) return false;
  if (looksLikeContinuation(currentPageText)) return false;

  const prevType = classifyDocument(previousPageText).type;
  const currType = classifyDocument(currentPageText).type;
  const typeBreak = prevType !== "inconnu" && currType !== "inconnu" && prevType !== currType;
  const headerBreak = hasNewDocumentHeader(currentPageText);

  return (typeBreak && headerBreak) || (headerBreak && prevMeaningful >= 120);
}

export function computePdfRanges(pageTexts: string[]): PageRange[] {
  if (pageTexts.length < PDF_SPLIT_MIN_PAGES) return [{ from: 1, to: pageTexts.length }];

  const ranges: PageRange[] = [];
  let start = 1;

  for (let page = 2; page <= pageTexts.length; page += 1) {
    const previous = pageTexts[page - 2] ?? "";
    const current = pageTexts[page - 1] ?? "";
    const detectedBoundary = shouldStartNewChunk(previous, current);

    // Keep annexes with their notice; page count alone is not a document boundary.
    if (detectedBoundary) {
      ranges.push({ from: start, to: page - 1 });
      start = page;
    }
  }

  ranges.push({ from: start, to: pageTexts.length });
  return ranges;
}

async function extractPdfPagesText(pdfData: Buffer): Promise<string[] | null> {
  try {
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const doc = await pdfjs.getDocument({ data: new Uint8Array(pdfData) }).promise;
    const pages: string[] = [];

    for (let i = 1; i <= doc.numPages; i += 1) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      const text = content.items
        .map((item: unknown) => {
          const obj = item as Record<string, unknown>;
          return typeof obj.str === "string" ? obj.str : "";
        })
        .join(" ");
      pages.push(text);
    }

    return pages;
  } catch {
    return null;
  }
}

function withPartSuffix(filename: string, index: number, total: number, from: number, to: number): string {
  const dot = filename.lastIndexOf(".");
  const base = dot > 0 ? filename.slice(0, dot) : filename;
  const ext = dot > 0 ? filename.slice(dot) : "";
  const padIndex = String(index).padStart(2, "0");
  const safeRange = from === to ? `p${from}` : `p${from}-${to}`;
  return `${base}_part-${padIndex}-sur-${total}_${safeRange}${ext || ".pdf"}`;
}

async function buildPdfChunks(pdfData: Buffer, ranges: PageRange[], originalName: string): Promise<Attachment[]> {
  const source = await PDFDocument.load(pdfData, { ignoreEncryption: true });
  const total = ranges.length;
  const result: Attachment[] = [];

  for (let i = 0; i < ranges.length; i += 1) {
    const range = ranges[i];
    const index = i + 1;
    const chunk = await PDFDocument.create();
    // Stable bytes prevent the recent-mail catch-up from importing the same PDF again.
    chunk.setCreationDate(new Date(0));
    chunk.setModificationDate(new Date(0));
    const pageIndexes: number[] = [];

    for (let p = range.from; p <= range.to; p += 1) {
      pageIndexes.push(p - 1);
    }

    const copiedPages = await chunk.copyPages(source, pageIndexes);
    for (const page of copiedPages) {
      chunk.addPage(page);
    }

    const bytes = await chunk.save({ useObjectStreams: false });
    result.push({
      filename: withPartSuffix(originalName, index, total, range.from, range.to),
      contentType: "application/pdf",
      content: Buffer.from(bytes),
      splitFromPage: range.from,
      splitToPage: range.to,
      splitIndex: index,
      splitTotal: total,
    });
  }

  return result;
}

async function splitPdfAttachment(att: Attachment): Promise<Attachment[] | null> {
  if (!PDF_SPLIT_ENABLED) return null;
  const pageTexts = await extractPdfPagesText(att.content);
  if (!pageTexts || pageTexts.length < PDF_SPLIT_MIN_PAGES) return null;

  const ranges = computePdfRanges(pageTexts);
  if (ranges.length <= 1) return null;
  if (ranges.length > PDF_SPLIT_MAX_CHUNKS) {
    log(`Découpage ignoré (${ranges.length} blocs > limite ${PDF_SPLIT_MAX_CHUNKS}): ${att.filename}`);
    return null;
  }

  try {
    return await buildPdfChunks(att.content, ranges, att.filename || "scan.pdf");
  } catch (e) {
    logError(`Découpage PDF échoué (${att.filename}), fallback document unique: ${e instanceof Error ? e.message : String(e)}`);
    return null;
  }
}

async function resolveSociete(toAddress: string): Promise<string> {
  const primaryEmail = extractPrimaryEmail(toAddress);
  const local = (primaryEmail.split("@")[0] ?? "").trim();
  const match = local.match(/^scan[+\-](.+)$/i);

  const candidates = [
    match?.[1] ? decodeURIComponent(match[1]).replace(/[._-]+/g, " ").trim() : null,
    process.env.SCAN_DEFAULT_SOCIETE?.trim() ?? null,
    process.env.ADMIN_SOCIETE?.trim() ?? null,
    "Mon espace",
  ].filter((value): value is string => !!value && value.length > 0);

  for (const candidate of candidates) {
    const found = await findSocieteInsensitive(candidate);
    if (found) return found;
  }

  return process.env.ADMIN_SOCIETE?.trim() || "Mon espace";
}

export async function processEmailAttachments(opts: {
  messageId: string;
  from: string;
  to: string;
  subject: string;
  previouslyReadAt?: Date;
  attachments: Attachment[];
}): Promise<{ imported: number; skipped: number; errors: string[] }> {
  const { messageId, from, to, subject, attachments } = opts;
  const societe = await resolveSociete(to);

  const owner=await prisma.societe.findUnique({where:{nom:societe},select:{organizationId:true}})
  const sender=extractPrimaryEmail(from).trim().toLowerCase()
  let profile:import("@/lib/centre/rules").Profile|undefined
  try{
    if(owner?.organizationId)profile=(await (await import("@/lib/centre/load")).scannerProfiles(owner.organizationId)).find(p=>p.email.trim().toLowerCase()===sender)
  }catch{profile={name:"Contrôle manuel",email:sender,mode:"auto",size:4}}
  let imported = 0;
  let skipped = 0;
  const errors: string[] = [];

  const fileNames = new Set<string>();
  async function importOneAttachment(att: Attachment, hold=false) {
    const realMime = detectMimeFromBytes(att.content);
    const effectiveMime = realMime ?? att.contentType;

    if (!ALLOWED_MIMES.has(effectiveMime)) {
      log(`Pièce jointe ignorée (type non autorisé): ${att.filename} [${effectiveMime}]`);
      return;
    }

    if (effectiveMime.startsWith("image/")) {
      if (isMailDecoration(att)) return;
      if (opts.previouslyReadAt && opts.previouslyReadAt.getTime() < SMALL_IMAGE_ROLLOUT && att.content.length < 50 * 1024) return;
    }

    if (att.content.length > MAX_FILE_SIZE) {
      const msg = `${att.filename}: taille trop grande (${Math.round(att.content.length / 1024 / 1024)}Mo)`;
      logError(msg);
      errors.push(msg);
      return;
    }

    const hash = fileHash(att.content);
    // Two different pages from a scanner can both be named "scan.jpg".
    const originalName = sanitizeFilename(att.filename || "scan");
    const fileName = fileNames.has(originalName) ? hash.slice(0, 8) + "-" + originalName : originalName;
    fileNames.add(originalName);
    const splitPart = att.splitFromPage && att.splitToPage ? `-p${att.splitFromPage}-${att.splitToPage}` : "";
    const messageKey = `${messageId}${splitPart}-${hash.slice(0, 8)}`;

    const existing = await prisma.emailScan.findFirst({
      where: { OR: [{ fileHash: hash }, { messageId: messageKey }, { societe, fileName, messageId: { startsWith: `${messageId}${splitPart}-` } }] },
      select: { id: true },
    });

    if (existing) {
      log(`Doublon détecté (hash ou messageId): ${att.filename}`);
      skipped += 1;
      return;
    }

    await prisma.emailScan.create({
      data: {
        societe,
        messageId: messageKey,
        fromAddress: from,
        subject,
        fileName,
        fileHash: hash,
        fileMime: effectiveMime,
        fileSize: att.content.length,
        fileData: att.content,
        origine: "email",
        status: hold ? "review_split" : "received",
        ...(hold ? {parsedData: JSON.stringify({mailSplit:true, mode:profile?.mode??"auto",size:profile?.size??4})} : {}),
      },
    });

    const splitLabel = att.splitFromPage && att.splitToPage
      ? ` [pages ${att.splitFromPage}${att.splitFromPage === att.splitToPage ? "" : `-${att.splitToPage}`}]`
      : "";
    log(`Document récupéré: ${att.filename}${splitLabel} (${Math.round(att.content.length / 1024)}Ko) — société: ${societe}`);
    imported += 1;
  }

  for (const att of attachments) {
    const realMime = detectMimeFromBytes(att.content);
    const effectiveMime = realMime ?? att.contentType;

    if (effectiveMime === "application/pdf") {
      // Preserve the original and let the operator confirm any proposed cuts.
      if(profile?.mode!=="unique"&&(profile||PDF_SPLIT_ENABLED)){
        let multi=true
        try{multi=(await PDFDocument.load(att.content,{updateMetadata:false})).getPageCount()>1}catch{}
        if(multi){await importOneAttachment(att,true);continue}
      }
    }

    await importOneAttachment(att);
  }

  return { imported, skipped, errors };
}

export async function fetchEmailsViaImap(): Promise<{ processed: number; errors: string[] }> {
  // .env values can carry stray leading/trailing whitespace (e.g. accidental
  // trailing space after pasting an app password) — trim defensively so a
  // hidden whitespace character never breaks IMAP auth silently.
  const host = process.env.EMAIL_HOST?.trim();
  const port = parseInt((process.env.EMAIL_PORT ?? "993").trim(), 10);
  const user = process.env.EMAIL_USER?.trim();
  const pass = process.env.EMAIL_PASSWORD?.trim();
  const secure = process.env.EMAIL_SECURE?.trim() !== "false";

  if (!host || !user || !pass) {
    return { processed: 0, errors: ["Variables EMAIL_HOST/EMAIL_USER/EMAIL_PASSWORD manquantes"] };
  }

  const { ImapFlow } = await import("imapflow");
  const mailparser = await import("mailparser");
  const simpleParser = mailparser.simpleParser;

  const client = new ImapFlow({
    host,
    port,
    secure,
    auth: { user, pass },
    logger: false,
  });

  // ImapFlow emits socket-level errors (timeouts, DNS issues) as async 'error'
  // events; without a listener Node treats them as uncaughtException and can
  // crash the dev server. The outer try/catch already reports connection
  // failures, so just swallow/log here to keep the poll cycle resilient.
  client.on("error", (e) => {
    logError(`Erreur socket IMAP: ${e instanceof Error ? e.message : String(e)}`);
  });

  let processed = 0;
  const errors: string[] = [];

  try {
    await client.connect();
    log(`Connexion IMAP réussie: ${host}`);
    const lock = await client.getMailboxLock("INBOX");

    try {
      // Only fetch unseen messages — fetching "1:*" would re-download the
      // full source (including attachments) of every already-processed
      // message on every single poll cycle, wasting bandwidth and time.
      // IMPORTANT: ImapFlow forbids running IMAP commands (like
      // messageFlagsAdd) while still iterating a fetch() generator — doing
      // so deadlocks the connection until the socket timeout fires. So we
      // fully drain the fetch generator into an array first, then issue
      // flag updates afterwards, once the FETCH command has completed.
      // Bound intake so a large inbox cannot consume the entire cron duration
      // before OCR gets a chance to process any of the imported courriers.
      const unseen = await client.search({ seen: false }, { uid: true });
      const since = new Date(Date.now() - RECENT_LOOKBACK_HOURS * 60 * 60 * 1000);
      const recent = await client.search({ since }, { uid: true });
      const messageUids = intakeMessageUids(unseen, recent, RECENT_FALLBACK_MAX_MESSAGES);
      const fetched = [];
      if (messageUids.length > 0) {
        for await (const msg of client.fetch(messageUids,
          { envelope: true, source: true, flags: true, internalDate: true }, { uid: true })) {
          fetched.push(msg);
        }
      }

      for (const msg of fetched) {
        try {
          const errorsBeforeMessage = errors.length;
          const source = msg.source;
          if (!source) continue;
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const parsed = await (simpleParser as any)(source, { skipImageLinks: true });
          const messageId = parsed.messageId ?? `imap-${msg.uid}`;
          const from = typeof parsed.from?.text === "string" ? parsed.from.text : "";
          const to = typeof parsed.to === "object" && parsed.to && "text" in parsed.to ? (parsed.to as { text: string }).text : (process.env.EMAIL_USER ?? "");
          const subject = parsed.subject ?? "";

          log(`Nouvel e-mail reçu de: ${from} — sujet: "${subject}"`);

          const attachments: Attachment[] = (parsed.attachments ?? []).map((a: { filename?: string; contentType: string; content: Buffer; cid?: string; contentDisposition?: string }) => ({
            filename: a.filename ?? "attachment",
            contentType: a.contentType,
            content: a.content,
            embedded: a.contentDisposition !== "attachment" && !!a.cid && typeof parsed.html === "string" && parsed.html.includes("cid:" + a.cid),
          }));

          if (attachments.length === 0) {
            log(`E-mail sans pièce jointe exploitable, ignoré`);
          } else {
            const result = await processEmailAttachments({
              messageId,
              previouslyReadAt: msg.flags?.has("\\Seen") && msg.internalDate instanceof Date ? msg.internalDate : undefined,
              from,
              to,
              subject,
              attachments,
            });
            processed += result.imported;
            errors.push(...result.errors);
          }

          // Failed imports must remain eligible for the next poll.
          if (errors.length === errorsBeforeMessage) {
            await client.messageFlagsAdd(msg.uid, ["\\Seen"], { uid: true });
          }
        } catch (e) {
          const errMsg = `Message UID ${msg.uid}: ${e instanceof Error ? e.message : String(e)}`;
          logError(errMsg);
          errors.push(errMsg);
        }
      }
    } finally {
      lock.release();
    }
  } catch (e) {
    const errMsg = `Erreur connexion IMAP: ${e instanceof Error ? e.message : String(e)}`;
    logError(errMsg);
    errors.push(errMsg);
  } finally {
    try { await client.logout(); } catch { /* ignore */ }
  }

  log(`Polling terminé: ${processed} document(s) importé(s)`);
  return { processed, errors };
}
