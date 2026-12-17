import { isolatedClients } from "@/lib/operational-scope"
import { recognizeScanSociete } from "@/lib/societe-detector";
import { enrichIncompleteFines } from "@/lib/fine-enrichment";
import { fineFields } from "@/lib/fine-fields";
import { findImmat, parseFine } from "@/lib/fine-parser";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { serverOcr } from "@/lib/server-ocr";
import { classifyDocument } from "@/lib/document-classifier";
import { analyzeDocumentText, commitDocumentAnalysis, type DocumentAnalysis } from "@/lib/document-import";
import type { FactureCourrierData } from "@/lib/comptabilite";

export { getEmailScanRecordHref } from "@/lib/scan-record-href";
export type ProcessScanResult = { id: string; status: string; error?: string };
const BATCH_SIZE = Math.max(1, Number(process.env.SCAN_PROCESS_BATCH_SIZE) || 2);
const MAX_CYCLES = Math.max(1, Number(process.env.SCAN_PROCESS_MAX_DRAIN_CYCLES) || 12);
const RUN_BUDGET_MS = 180_000;

/** One owner-bound scan becomes one record, including uncertain documents, without sending mail. */
export async function processPendingEmailScans(id?: string, attemptedIds: string[] = [], scope: Prisma.EmailScanWhereInput = {}) {
  const staleBefore = new Date(Date.now() - 10 * 60_000);
  const available: Prisma.EmailScanWhereInput = {
    AND: [scope], courrierId: null, contraventionId: null,
    OR: [
      { status: "received" }, { status: "analyzed" },
      // Only new mail bundles awaiting their first analysis. Older reviews stay untouched.
      { status: "review_split", origine: "email", manualClassifiedAt: null, parsedData: { startsWith: '{"mailSplit":true,' } },
      { status: "error", ...(id ? {} : { retryCount: { lt: 3 } }) },
      { status: "processing", updatedAt: { lt: staleBefore } },
      { status: "waiting_parts", updatedAt: { lt: staleBefore } },
    ],
  };
  const rows = await prisma.emailScan.findMany({
    where: { ...available, id: id ?? { notIn: attemptedIds } }, take: id ? 1 : BATCH_SIZE,
    orderBy: [{ retryCount: "asc" }, { receivedAt: "desc" }],
    select: { id: true, societe: true, fileName: true, fileMime: true, fileSize: true, receivedAt: true, messageId: true, fileHash: true, origine:true, manualClassifiedAt:true, parsedData:true, ocrText: true },
  });
  const results: ProcessScanResult[] = [];
  let processed = 0;
  for (const row of rows) {
    const claimed = await prisma.emailScan.updateMany({ where: { ...available, id: row.id }, data: { status: "processing", retryCount: { increment: 1 } } });
    if (!claimed.count) continue;
    const sourcePrefix = row.messageId?.replace(/-[a-f0-9]{8}$/i, "-");
    const identities: Prisma.EmailScanWhereInput[] = [
      ...(row.fileHash ? [{ fileHash: row.fileHash }] : []),
      ...(sourcePrefix && sourcePrefix !== row.messageId ? [{ messageId: { startsWith: sourcePrefix }, fileName: row.fileName }] : []),
    ];
    try {
      const owner = await prisma.societe.findUnique({ where: { nom: row.societe }, select: { nom: true, organizationId: true, isOrganizationHome: true } });
      if (!owner) throw new Error("Société de réception introuvable.");
      const prior = identities.length ? await prisma.emailScan.findFirst({
        where: { id: { not: row.id }, societe: owner.nom, status: "created", AND: [
          { OR: identities }, { OR: [{ courrierId: { not: null } }, { contraventionId: { not: null } }] },
        ] },
        select: { courrierId: true, contraventionId: true },
      }) : null;
      if (prior) {
        await prisma.emailScan.update({ where: { id: row.id }, data: { ...prior, status: "created", errorMessage: null, processedAt: new Date() } });
        processed++; results.push({ id: row.id, status: "created" }); continue;
      }
      const raw = await prisma.$queryRaw<{ fileData: Buffer }[]>`SELECT "fileData" FROM "EmailScan" WHERE id = ${row.id}`;
      const fileData = raw[0]?.fileData;
      if (!fileData?.length) throw new Error("Le fichier original est indisponible.");
      let meta;
      try { meta = row.parsedData ? JSON.parse(row.parsedData) : null; }
      catch {
        // Never file a damaged bundle as a single document.
        if (row.parsedData?.startsWith('{"mailSplit":true,')) meta = { mailSplit: true, mode: "auto", size: 4 };
      }
      const email = row.origine === "email";
      if (email && meta?.mailSplit === true) {
        const { mode, size } = meta;
        let mailPreview: import("./centre/analyse").Insight[] | undefined;
        try {
          if (owner.organizationId && !row.manualClassifiedAt) {
            mailPreview = await (await import("@/lib/centre/mail-advice")).mailAdvice(
              owner.organizationId, Buffer.from(fileData), row.fileMime, row.fileHash);
          }
        } catch { console.warn("[EMAIL-SCAN] Analyse OpenAI indisponible pour le lot, contrôle manuel requis."); }
        if (mailPreview) console.log("[EMAIL-SCAN] Analyse OpenAI terminée, découpage à vérifier.");
        await prisma.emailScan.update({ where: { id: row.id }, data: {
          status: "review_split", parsedData: JSON.stringify({ mode, size, mailPreview }),
          errorMessage: mailPreview ? null : "Analyse indisponible · vérifiez le découpage manuellement.",
        } });
        results.push({ id: row.id, status: "review_split" });
        continue;
      }
      let text = row.ocrText ?? "";
      let extractionWarning: string | null = null;
      if (text.replace(/\s/g, "").length < 10) {
        try { text = await serverOcr(Buffer.from(fileData), row.fileMime); }
        catch (error) { console.error("[SCAN-OCR]", error instanceof Error ? error.message : "Lecture indisponible"); extractionWarning = "Lecture automatique impossible : vérifiez le document original avant transmission."; }
      }
      const meaningful=text.replace(/^--- PAGE \d+ ---/gm,"").replace(/\s/g,"")
      const readable = meaningful.length >= 10;
      const candidates = owner.isOrganizationHome && owner.organizationId
        ? await prisma.societe.findMany({ where: { organizationId: owner.organizationId, id: { notIn: isolatedClients }, isOrganizationHome: false, disabledAt: null, archivedAt: null }, select: { nom: true, siret: true, siren:true, addressLine1:true, postalCode:true, tradeName: true } }) : [];
      const fineDocument = readable && classifyDocument(text).type === "contravention";
      const plate = fineDocument ? findImmat(text) : undefined;
      const vehicles = plate && candidates.length ? await prisma.vehicule.findMany({
        where: { societe: { in: candidates.map(candidate => candidate.nom) }, immatriculation: plate },
        select: { societe: true },
      }) : [];
      let recognition = recognizeScanSociete(text, candidates, vehicles.map(vehicle => vehicle.societe), row.fileName);
      Object.assign(recognition,{readable})
      let hints:import("./centre/analyse").Insight[]=[]
      // Approving page boundaries is not a manual choice of document category.
      const manuallyClassified = !!row.manualClassifiedAt && !(email && meta?.splitReviewed === true);
      if(owner.organizationId && (owner.isOrganizationHome || email)){
        try{
          if(Array.isArray(meta?.preview) && meta.preview.length) hints=meta.preview
          else if(email && !manuallyClassified && !meta?.splitReviewed){
            hints=await (await import("@/lib/centre/mail-advice")).mailAdvice(owner.organizationId,Buffer.from(fileData),row.fileMime)
            console.log("[EMAIL-SCAN] Analyse OpenAI terminée pour une pièce jointe.")
          }
        }catch{
          console.warn("[EMAIL-SCAN] Analyse OpenAI indisponible, contrôle manuel requis.")
          Object.assign(recognition,{advice:"Analyse indisponible · contrôle manuel requis",agrees:false})
        }
      }
      let targetSociete = recognition.societe ?? owner.nom;
      const analysis: DocumentAnalysis = readable ? analyzeDocumentText(text, targetSociete) : {
        type: "inconnu", confidenceLabel: "Faible", confidenceScore: 0, fields: { typeDetecte: "Document à vérifier" },
      };
      // Keep recognizable fines in their module even when some fields are unreadable.
      if (fineDocument && analysis.type !== "contravention") { analysis.type = "contravention"; analysis.fields = fineFields(parseFine(text)); }
      let invoiceReview: FactureCourrierData["invoiceReview"];
      if(hints.length){
        const {compareAdvice,inferInvoice}=await import("@/lib/centre/advice")
        const review=compareAdvice(hints,recognition,candidates,analysis.fields,plate??undefined)
        const inferred=inferInvoice(analysis.type,hints,manuallyClassified)
        if (inferred) {
          analysis.type = "facture";
          // Unconfirmed values stay in the draft. Do not compare the model against itself.
          analysis.fields = {};
          review.agrees = false;
        }
        Object.assign(recognition,review)
        targetSociete=recognition.societe??owner.nom
        if (!manuallyClassified && analysis.type === "facture" && (inferred || !recognition.societe)) {
          const issuers = [...new Set(hints.map(p => p.issuer?.trim()).filter(Boolean))];
          const lot = row.messageId.match(/^lot-([a-f0-9-]{36})-/i)?.[1];
          invoiceReview = {
            conflict: recognition.method === "ambigu",
            unassigned: !recognition.societe,
            ...(lot && { lot }),
            ...(issuers.length === 1 && issuers[0] && { emetteur: issuers[0] }),
            ...(review.suggestion.ref && { reference: review.suggestion.ref }),
            ...(review.suggestion.amount && { montant: review.suggestion.amount }),
            ...(review.suggestion.due && { echeance: review.suggestion.due }),
          };
        }
      }
      await prisma.emailScan.update({ where: { id: row.id }, data: { ocrText: text } });
      await prisma.$transaction(async (tx) => {
        // Serialize numbering and duplicate checks within the receiving company.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${targetSociete}))`;
        const current = await tx.emailScan.findUnique({ where: { id: row.id }, select: { courrierId: true, contraventionId: true } });
        if (!current || current.courrierId || current.contraventionId) return;
        const duplicate = identities.length ? await tx.emailScan.findFirst({
          where: { id: { not: row.id }, societe: owner.nom, status: "created", AND: [
            { OR: identities }, { OR: [{ courrierId: { not: null } }, { contraventionId: { not: null } }] },
          ] },
          select: { courrierId: true, contraventionId: true },
        }) : null;
        if (duplicate) {
          await tx.emailScan.update({ where: { id: row.id }, data: { ...duplicate, status: "created", errorMessage: null, processedAt: new Date() } });
          return;
        }
        if (analysis.type === "contravention" && analysis.fields.numAvis) {
          const fine = await tx.contravention.findFirst({ where: { societe: targetSociete, numAvis: String(analysis.fields.numAvis) }, select: { id: true } });
          if (fine) {
            await tx.emailScan.update({ where: { id: row.id }, data: { contraventionId: fine.id, status: "created", errorMessage: null, processedAt: new Date() } });
            return;
          }
        }
        const committed = await commitDocumentAnalysis(row.id, owner.nom, {
          finalType: analysis.type, targetSociete, fields: analysis.fields, duplicate: null, duplicateAction: "creer_quand_meme", automatic: true, visibleClient: false,
          societeRecognition: owner.isOrganizationHome ? recognition : undefined,
          source: { fileName: row.fileName, fileMime: row.fileMime, fileSize: row.fileSize, fileData: Buffer.from(fileData), receivedAt: row.receivedAt, ocrText: text },
        }, tx);
        if (committed.status === "created" && committed.recordId && analysis.type !== "contravention" && (owner.isOrganizationHome || invoiceReview)) {
          const courrier = analysis.type === "sinistre"
            ? await tx.courrier.findFirst({ where: { sinistreId: committed.recordId }, select: { id: true, data: true } })
            : await tx.courrier.findUnique({ where: { id: committed.recordId }, select: { id: true, data: true } });
          if (courrier) await tx.courrier.update({ where: { id: courrier.id }, data: { data: {
            ...(courrier.data as Prisma.JsonObject),
            ...(invoiceReview && { invoiceReview, statutClassification: "À vérifier" }),
            societeRecognition: { societe:recognition.societe,method:recognition.method,readable, receivedBy: owner.nom, recognizedAt: new Date().toISOString() }
          } } });
        }
        await tx.emailScan.update({ where: { id: row.id }, data: {
          ...("advice" in recognition?{parsedData:JSON.stringify({centreAdvice:recognition})}:{}),
          errorMessage: extractionWarning ?? (analysis.confidenceLabel === "Faible" ? "Classé automatiquement : certaines informations restent à vérifier dans le dossier." : null),
        } });
      }, { timeout: 30_000 });
      processed++;
      results.push({ id: row.id, status: "created" });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Classement automatique indisponible.";
      await prisma.emailScan.update({ where: { id: row.id }, data: { status: "error", errorMessage: message, processedAt: new Date() } });
      results.push({ id: row.id, status: "error", error: message });
    }
  }
  return { processed, results, message: rows.length ? undefined : "Aucun scan à traiter" };
}

export async function drainPendingEmailScans(scope: Prisma.EmailScanWhereInput = {}) {
  const started = Date.now(); const attempted: string[] = []; const results: ProcessScanResult[] = [];
  let processed = 0, cycles = 0;
  while (cycles < MAX_CYCLES && Date.now() - started < RUN_BUDGET_MS) {
    const batch = await processPendingEmailScans(undefined, attempted, scope);
    cycles++; processed += batch.processed; results.push(...batch.results); attempted.push(...batch.results.map((r) => r.id));
    if (!batch.results.length) break;
  }
  await enrichIncompleteFines(scope);
  return { processed, cycles, results };
}
