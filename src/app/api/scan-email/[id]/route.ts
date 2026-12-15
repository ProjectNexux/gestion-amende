import { scanFileName } from "@/lib/scan-file-name";
import { fineFileDisposition } from "@/lib/fine-file-name";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSociete, isAdminSession } from "@/lib/auth";
import { clientDocumentFilter } from "@/lib/client-document-access";
import { isSocieteVisible } from "@/lib/org-scope";

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const societe = await getSociete();
  if (!societe) return NextResponse.json({ error: "Non connecté" }, { status: 401 });

  const { id } = await params;
  const isAdmin = await isAdminSession();

  const scan = await prisma.emailScan.findUnique({
    where: { id },
    select: { id: true, receivedAt: true, societe: true, fileName: true, fileMime: true, parsedData: true, contraventionId: true, courrierId: true },
  });
  if (!scan) return NextResponse.json({ error: "Scan introuvable" }, { status: 404 });
  const allowed = isAdmin
    ? await isSocieteVisible(scan.societe)
    : scan.contraventionId
      ? !!(await prisma.contravention.findFirst({ where: { id: scan.contraventionId, ...clientDocumentFilter(societe) }, select: { id: true } }))
      : scan.courrierId
        ? !!(await prisma.courrier.findFirst({ where: { id: scan.courrierId, ...clientDocumentFilter(societe) }, select: { id: true } }))
        : scan.societe === societe;
  if (!allowed) return NextResponse.json({ error: "Scan introuvable" }, { status: 404 });

  // Read bytes only after access is checked; raw bytea avoids the Prisma Bytes adapter limit.
  const rows = await prisma.$queryRaw<{ fileData: Buffer }[]>`SELECT "fileData" FROM "EmailScan" WHERE id = ${id}`;
  if (!rows[0]) return NextResponse.json({ error: "Scan introuvable" }, { status: 404 });
  const download = request.nextUrl.searchParams.get("download") === "1";
  const fine = scan.contraventionId ? await prisma.contravention.findUnique({ where: { id: scan.contraventionId }, select: { societe: true, numDossier: true, numAvis: true, immatriculationOcr: true, dateInfraction: true } }) : null;
  const courrier = scan.courrierId ? await prisma.courrier.findUnique({ where: { id: scan.courrierId }, select: { type: true, societe: true } }) : null;
  const safeName = scanFileName({ ...scan, societe: courrier?.societe ?? scan.societe }, courrier?.type, fine);

  return new NextResponse(new Uint8Array(rows[0].fileData), {
    headers: {
      "Content-Type": scan.fileMime,
      "Content-Disposition": fineFileDisposition(safeName, download),
      "Cache-Control": "private, max-age=60",
    },
  });
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const societe = await getSociete();
  if (!societe) return NextResponse.json({ error: "Non connecté" }, { status: 401 });

  const { id } = await params;
  const isAdmin = await isAdminSession();

  const scan = await prisma.emailScan.findUnique({ where: { id }, select: { id: true, societe: true } });
  if (!scan || !(await isSocieteVisible(scan.societe))) {
    return NextResponse.json({ error: "Scan introuvable" }, { status: 404 });
  }

  // Only the received scan (and its file) is deleted — any contravention
  // already created from it is a separate record and is left untouched.
  await prisma.emailScan.delete({ where: { id } });

  return NextResponse.json({ success: true });
}
