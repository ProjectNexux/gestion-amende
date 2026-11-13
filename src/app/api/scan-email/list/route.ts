import { NextResponse } from "next/server";
import { distinctScanImports } from "@/lib/scan-list";
import { prisma } from "@/lib/prisma";
import { getSociete } from "@/lib/auth";
import { getVisibleSocieteFilter } from "@/lib/org-scope";

export async function GET() {
  const societe = await getSociete();
  if (!societe) return NextResponse.json({ error: "Non connecté" }, { status: 401 });

  const scans = await prisma.emailScan.findMany({
    where: await getVisibleSocieteFilter(),
    select: {
      id: true,
      messageId: true,
      societe: true,
      fileName: true,
      fileMime: true,
      fileSize: true,
      fromAddress: true,
      subject: true,
      status: true,
      errorMessage: true,
      contraventionId: true,
      courrierId: true,
      parsedData: true,
      receivedAt: true,
      processedAt: true,
      updatedAt: true,
      origine: true,
    },
    orderBy: { receivedAt: "desc" },
  });

  // Each split part may contain a different kind of mail. Collapsing a whole
  // e-mail into its first created record hid the other courriers and their types.
  const rows = distinctScanImports(scans).map((scan) => ({ ...scan, courrierType: null as string | null }));

  const courrierIds = [...new Set(rows.map((scan) => scan.courrierId).filter((id): id is string => !!id))];
  const courrierTypes = courrierIds.length > 0
    ? await prisma.courrier.findMany({
        where: { id: { in: courrierIds } },
        select: { id: true, type: true, data: true },
      })
    : [];
  const courrierTypeById = new Map(courrierTypes.map((courrier) => [courrier.id, courrier.type]));
  const transmissionById = new Map(
    courrierTypes.map((courrier) => [
      courrier.id,
      (courrier.data as Record<string, unknown> | null)?.transmissionClient ?? null,
    ])
  );

  return NextResponse.json(rows.map((scan) => ({
    ...scan,
    courrierType: scan.courrierId ? courrierTypeById.get(scan.courrierId) ?? null : null,
    transmissionClient: scan.courrierId ? transmissionById.get(scan.courrierId) ?? null : null,
  })));
}
