import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { serverOcr } from "@/lib/server-ocr";
import { parseFine, type ParsedFine } from "@/lib/fine-parser";
import { fineFields } from "@/lib/fine-fields";

const selectFine = { id: true, societe: true, numAvis: true, dateReceptionAvis: true, dateInfraction: true, heureInfraction: true, natureInfraction: true, lieuInfraction: true, immatriculationOcr: true, montantAmende: true, dateLimitePaiement: true, vitesseConstatee: true, vitesseAutorisee: true, pointsRetires: true, rawOcrText: true, updatedAt: true } as const;
export function fineRecordFields(parsed: ParsedFine, receivedAt: Date) {
  return { numAvis: parsed.numAvis, dateReceptionAvis: receivedAt.toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" }), dateInfraction: parsed.dateInfraction, heureInfraction: parsed.heureInfraction, natureInfraction: parsed.natureInfraction, lieuInfraction: parsed.lieuInfraction, immatriculationOcr: parsed.immatriculation, montantAmende: parsed.montantAmende, dateLimitePaiement: parsed.dateLimitePaiement, vitesseConstatee: parsed.vitesseConstatee, vitesseAutorisee: parsed.vitesseAutorisee, pointsRetires: parsed.pointsRetires };
}
export function missingFineFields(existing: Record<string, unknown>, detected: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(detected).filter(([key, value]) => value !== undefined && value !== null && value !== "" && (existing[key] === null || existing[key] === undefined || existing[key] === "")));
}

export async function enrichFineFromScan(id: string, scope: Prisma.ContraventionWhereInput = {}, force = false) {
  const fine = await prisma.contravention.findFirst({ where: { id, ...scope }, select: selectFine });
  if (!fine) throw Error("Dossier introuvable.");
  const scan = await prisma.emailScan.findFirst({ where: { contraventionId: id }, orderBy: { createdAt: "asc" }, select: { id: true, fileMime: true, receivedAt: true, ocrText: true, parsedData: true } });
  if (!scan) return { updated: 0, readable: false, message: "Aucun avis joint à ce dossier." };
  let metadata: Record<string, unknown> = {};
  try { const data = JSON.parse(scan.parsedData ?? "{}"); if (data && typeof data === "object" && !Array.isArray(data)) metadata = data; } catch { /* legacy metadata */ }
  if (!force && metadata.fineExtractionVersion === 2) return { updated: 0, readable: true };
  try {
    let text = !force ? scan.ocrText || fine.rawOcrText || "" : "";
    if (text.replace(/\s/g, "").length < 10) {
      const rows = await prisma.$queryRaw<{ fileData: Buffer }[]>`SELECT "fileData" FROM "EmailScan" WHERE id = ${scan.id}`;
      if (!rows[0]?.fileData?.length) throw Error("Fichier original indisponible.");
      text = await serverOcr(Buffer.from(rows[0].fileData), scan.fileMime);
    }
    if (text.replace(/\s/g, "").length < 10) throw Error("Lecture insuffisante.");
    const parsed = parseFine(text); // Do not guess a different known vehicle from a similar plate.
    const detected = fineRecordFields(parsed, scan.receivedAt);
    let count = 0;
    await prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'fine-file:' + id}))`;
      const latestScan = await tx.emailScan.findUnique({ where: { id: scan.id }, select: { parsedData: true } });
      let latestMetadata = metadata;
      try { const value = JSON.parse(latestScan?.parsedData ?? "{}"); if (value && typeof value === "object" && !Array.isArray(value)) latestMetadata = value; } catch { /* preserve known metadata */ }
      for (let attempt = 0; attempt < 2; attempt++) {
        const current = await tx.contravention.findFirst({ where: { id, ...scope }, select: selectFine });
        if (!current) throw Error("Dossier introuvable.");
        const patch = missingFineFields(current, detected);
        const data = { ...patch, ...(!current.rawOcrText ? { rawOcrText: text } : {}) };
        const result = await tx.contravention.updateMany({ where: { id, ...scope, updatedAt: current.updatedAt, ...Object.fromEntries(Object.keys(patch).map(key => [key, current[key as keyof typeof current]])) }, data });
        if (result.count) { count = Object.keys(patch).length; break; }
      }
      await tx.emailScan.updateMany({ where: { contraventionId: id }, data: { ocrText: text, errorMessage: null, parsedData: JSON.stringify({ ...latestMetadata, ...fineFields(parsed), dateReceptionAvis: detected.dateReceptionAvis, fineExtractionVersion: 2 }) } });
    });
    return { updated: count, readable: true, message: count ? `${count} information(s) complétée(s) et enregistrée(s).` : "Lecture terminée. Les informations déjà enregistrées sont conservées." };
  } catch (error) {
    const attempts = Number(metadata.fineExtractionAttempts ?? 0) + 1;
    await prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'fine-file:' + id}))`;
      const latestScan = await tx.emailScan.findUnique({ where: { id: scan.id }, select: { parsedData: true } });
      let latestMetadata = metadata;
      try { const value = JSON.parse(latestScan?.parsedData ?? "{}"); if (value && typeof value === "object" && !Array.isArray(value)) latestMetadata = value; } catch { /* preserve known metadata */ }
      await tx.emailScan.updateMany({ where: { contraventionId: id }, data: { parsedData: JSON.stringify({ ...latestMetadata, fineExtractionAttempts: attempts, fineExtractionFailed: attempts >= 3 }), errorMessage: "Lecture automatique à relancer : le document original est conservé." } });
    });
    console.error("[PV-OCR]", error instanceof Error ? error.message : "Lecture indisponible");
    return { updated: 0, readable: false, message: "La lecture automatique n’a pas abouti. Le document original et vos informations sont conservés." };
  }
}

export async function enrichIncompleteFines(scope: Prisma.EmailScanWhereInput = {}) {
  const rows = await prisma.emailScan.findMany({ where: { AND: [scope, { OR: [{ parsedData: null }, { AND: [{ parsedData: { not: { contains: '"fineExtractionVersion":2' } } }, { parsedData: { not: { contains: '"fineExtractionFailed":true' } } }] }] }], contraventionId: { not: null }, status: "created" }, orderBy: { receivedAt: "desc" }, take: 1, select: { contraventionId: true } });
  for (const row of rows) if (row.contraventionId) await enrichFineFromScan(row.contraventionId);
}
