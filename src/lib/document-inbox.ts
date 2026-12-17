import { prisma } from "@/lib/prisma";
import { courrierTypeLabel, COURRIER_LIST_SELECT } from "@/lib/courriers";
import { courrierTreatment } from "@/lib/courrier-treatment";
import { deliveryStatus } from "@/lib/fine-delivery-status";
import { fineFileName } from "@/lib/fine-file-name";
import { getEmailScanRecordHref } from "@/lib/scan-record-href";
import { distinctScanImports, scanNeedsReview } from "@/lib/scan-list";

export function categoryLabel(key: string) {
  return key === "contravention" ? "Contravention" : courrierTypeLabel(key);
}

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
    select: { id: true, societe: true, updatedAt: true, numDossier: true, numAvis: true, immatriculationOcr: true, dateInfraction: true, natureInfraction: true, transmissionClient: true, societesDestinataires: true, visibleClient: true },
  }) : [];
  const homeNames = new Set(companies.filter(company => company.isOrganizationHome).map(company => company.nom));
  const rows = [
    ...courriers.map(courrier => {
      const recognition = documentData(documentData(courrier.data).societeRecognition);
      const href = getEmailScanRecordHref({ courrierId: courrier.id, courrierType: courrier.type, sinistreId: courrier.sinistreId });
      return {
        kind: "courrier" as const, category: courrier.type, id: courrier.id, societe: courrier.societe,
        needsCompany: homeNames.has(courrier.societe) && (recognition.societe === null || ["EMAIL_SCAN", "IMPORT"].includes(courrier.source)),
        recognized: typeof recognition.societe === "string",
        title: courrierTypeLabel(courrier.type), fileName: courrier.fileName, fileMime: courrier.fileMime,
        source: courrier.source, receivedAt: courrier.receivedAt, status: courrierTreatment(courrier),
        modified: courrier.updatedAt, incomplete: !courrier.fileSize || !!documentData(courrier.data).transmissionClient, visible: courrier.visibleClient, delivery: deliveryStatus(courrier),
        detailHref: href && href !== "/courriers" ? href : `/courriers/${courrier.id}`,
        fileUrl: `/api/courriers/${courrier.id}`,
      };
    }),
    ...fines.map(fine => {
      const scan = byFineId.get(fine.id)!;
      const delivery = deliveryStatus(fine);
      return {
        kind: "pv" as const, category: "contravention", id: fine.id, societe: fine.societe,
        needsCompany: homeNames.has(fine.societe) && !delivery.sent,
        recognized: !homeNames.has(fine.societe),
        title: fine.numAvis ? `PV · Avis ${fine.numAvis}` : `PV · ${fine.numDossier}`,
        fileName: fineFileName(fine, scan), fileMime: scan.fileMime,
        source: scan.origine === "manuel" ? "IMPORT" : "EMAIL_SCAN",
        receivedAt: scan.receivedAt,
        status: delivery.sent ? "traite" as const : "non-traite" as const,
        modified: fine.updatedAt, incomplete: !fine.numAvis?.trim() || fine.transmissionClient!=null, visible: fine.visibleClient, delivery,
        detailHref: `/contraventions/${fine.id}`,
        fileUrl: `/api/contraventions/${fine.id}/document`,
      };
    }),
  ].sort((a, b) => b.receivedAt.getTime() - a.receivedAt.getTime() || a.id.localeCompare(b.id));
  return { rows, companies, courriers };
}

// Même dédoublonnage et même filtre que Documents reçus, sans charger les fichiers.
export async function scanReviewCounts(scope: { societe: string } | { societe: { in: string[] } }) {
  const pending = distinctScanImports(await prisma.emailScan.findMany({
    where: scope, orderBy: { receivedAt: "desc" },
    select: { societe: true, messageId: true, fileName: true, status: true, courrierId: true, contraventionId: true },
  })).filter(scanNeedsReview);
  return { count: pending.length, active: pending.some(scan => scan.status !== "error") };
}
