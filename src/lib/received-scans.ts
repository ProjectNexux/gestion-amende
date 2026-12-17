import { scanFileName } from "@/lib/scan-file-name";
import { distinctScanImports } from "@/lib/scan-list";
import { prisma } from "@/lib/prisma";
import { courrierTreatment } from "@/lib/courrier-treatment";
import { deliveryStatus } from "@/lib/fine-delivery-status";
import type { TransmissionClientInfo } from "@/app/courriers/actions";

export async function getReceivedScans(scope: { societe: string } | { societe: { in: string[] } }) {
  const scans = distinctScanImports(await prisma.emailScan.findMany({
    where: scope,
    select: {
      id: true, messageId: true, societe: true, fileName: true, fileMime: true, fileSize: true,
      fromAddress: true, subject: true, status: true, errorMessage: true, retryCount: true,
      contraventionId: true, courrierId: true, parsedData: true, receivedAt: true, processedAt: true,
      updatedAt: true, origine: true,
    },
    orderBy: { receivedAt: "desc" },
  }));
  const courrierIds = [...new Set(scans.flatMap(scan => scan.courrierId ? [scan.courrierId] : []))];
  const fineIds = [...new Set(scans.flatMap(scan => scan.contraventionId ? [scan.contraventionId] : []))];
  const [courriers, fines] = await Promise.all([
    courrierIds.length ? prisma.courrier.findMany({
      where: { id: { in: courrierIds }, ...scope },
      select: { id: true, societe: true, fileName: true, type: true, data: true, visibleClient: true, societesDestinataires: true, sinistreId: true, sinistre: { select: { statut: true } } },
    }) : [],
    fineIds.length ? prisma.contravention.findMany({
      where: { id: { in: fineIds }, ...scope },
      select: { id: true, societe: true, numDossier: true, numAvis: true, immatriculationOcr: true, dateInfraction: true, transmissionClient: true, visibleClient: true, societesDestinataires: true },
    }) : [],
  ]);
  const courrierById = new Map(courriers.map(courrier => [courrier.id, courrier]));
  const fineById = new Map(fines.map(fine => [fine.id, fine]));

  return scans.map(scan => {
    const courrier = scan.courrierId ? courrierById.get(scan.courrierId) : undefined;
    const fine = scan.contraventionId ? fineById.get(scan.contraventionId) : undefined;
    const delivery = fine ? deliveryStatus(fine) : courrier ? deliveryStatus(courrier) : null;
    const data = (courrier?.data as Record<string, unknown> | null) ?? {};
    return {
      ...scan,
      detectedSociete: fine?.societe ?? courrier?.societe ?? null,
      receivedAt: scan.receivedAt.toISOString(),
      processedAt: scan.processedAt?.toISOString() ?? null,
      updatedAt: scan.updatedAt.toISOString(),
      displayFileName: courrier?.fileName ?? scanFileName(scan, null, fine),
      sinistreId: courrier?.sinistreId ?? null,
      courrierType: courrier?.type ?? null,
      transmissionClient: (fine?.transmissionClient ?? data.transmissionClient ?? null) as TransmissionClientInfo | null,
      delivery,
      treatment: fine ? (delivery?.sent ? "traite" as const : "non-traite" as const) : courrier ? courrierTreatment(courrier) : null,
    };
  });
}

export type ReceivedScan = Awaited<ReturnType<typeof getReceivedScans>>[number];
