import { prisma } from "@/lib/prisma";
import { courrierTypeLabel, COURRIER_LIST_SELECT } from "@/lib/courriers";
import { courrierTreatment } from "@/lib/courrier-treatment";
import { fineDeliveryStatus } from "@/lib/fine-delivery-status";
import { fineFileName } from "@/lib/fine-file-name";
import { getEmailScanRecordHref } from "@/lib/scan-record-href";
import type { Prisma } from "@prisma/client";

export function reviewHref(kind: "courrier" | "pv", id: string) {
  return `/courriers/traitement?kind=${kind}&id=${encodeURIComponent(id)}`;
}

export function documentData(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export async function getDocumentInbox(scope: { societe: string } | { societe: { in: string[] } }) {
  const [courriers, scans, companies] = await Promise.all([
    prisma.courrier.findMany({ where: scope, select: { ...COURRIER_LIST_SELECT, sinistre: { select: { statut: true } } } }),
    prisma.emailScan.findMany({
      where: { ...scope, contraventionId: { not: null } },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      distinct: ["contraventionId"],
      select: { contraventionId: true, fileMime: true, parsedData: true, receivedAt: true, origine: true },
    }),
    prisma.societe.findMany({ where: { nom: scope.societe }, select: { nom: true, isOrganizationHome: true, disabledAt: true, archivedAt: true, siret: true, tradeName: true }, orderBy: { nom: "asc" } }),
  ]);
  const byFineId = new Map(scans.map(scan => [scan.contraventionId, scan]));
  const fines = scans.length ? await prisma.contravention.findMany({
    where: { ...scope, id: { in: scans.flatMap(scan => scan.contraventionId ? [scan.contraventionId] : []) } },
    select: { id: true, societe: true, numDossier: true, numAvis: true, immatriculationOcr: true, dateInfraction: true, natureInfraction: true, transmissionClient: true, societesDestinataires: true, visibleClient: true },
  }) : [];
  const homeNames = new Set(companies.filter(company => company.isOrganizationHome).map(company => company.nom));
  const rows = [
    ...courriers.map(courrier => {
      const recognition = documentData(documentData(courrier.data).societeRecognition);
      const href = getEmailScanRecordHref({ courrierId: courrier.id, courrierType: courrier.type, sinistreId: courrier.sinistreId });
      return {
        kind: "courrier" as const, id: courrier.id, societe: courrier.societe,
        needsCompany: homeNames.has(courrier.societe) && (recognition.societe === null || ["EMAIL_SCAN", "IMPORT"].includes(courrier.source)),
        recognized: typeof recognition.societe === "string",
        title: courrierTypeLabel(courrier.type), fileName: courrier.fileName, fileMime: courrier.fileMime,
        source: courrier.source, receivedAt: courrier.receivedAt, status: courrierTreatment(courrier),
        visible: courrier.visibleClient,
        detailHref: href && href !== "/courriers" ? href : `/courriers/${courrier.id}`,
        fileUrl: `/api/courriers/${courrier.id}`,
      };
    }),
    ...fines.map(fine => {
      const scan = byFineId.get(fine.id)!;
      const sent = fineDeliveryStatus(fine).sent;
      return {
        kind: "pv" as const, id: fine.id, societe: fine.societe,
        needsCompany: homeNames.has(fine.societe) && !sent,
        recognized: !homeNames.has(fine.societe),
        title: fine.numAvis ? `PV · Avis ${fine.numAvis}` : `PV · ${fine.numDossier}`,
        fileName: fineFileName(fine, scan), fileMime: scan.fileMime,
        source: scan.origine === "manuel" ? "IMPORT" : "EMAIL_SCAN",
        receivedAt: scan.receivedAt,
        status: sent ? "traite" as const : "non-traite" as const,
        visible: fine.visibleClient,
        detailHref: `/contraventions/${fine.id}`,
        fileUrl: `/api/contraventions/${fine.id}/document`,
      };
    }),
  ].sort((a, b) => b.receivedAt.getTime() - a.receivedAt.getTime() || a.id.localeCompare(b.id));
  return { rows, companies };
}

export const RECEIVING_SCANS = {
  courrierId: null,
  contraventionId: null,
  status: { in: ["received", "processing", "analyzed", "waiting_parts"] },
} satisfies Prisma.EmailScanWhereInput;
