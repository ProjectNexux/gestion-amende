import { clientDocumentFilter } from "@/lib/client-document-access";
import { fineFileName, fineFileDisposition } from "@/lib/fine-file-name";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSociete } from "@/lib/auth";
export const dynamic = "force-dynamic";
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const societe = await getSociete();
  if (!societe) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  const { id } = await params;
  const fine = await prisma.contravention.findFirst({ where: { id, ...clientDocumentFilter(societe) }, select: { id: true, societe: true, numDossier: true, numAvis: true, immatriculationOcr: true, dateInfraction: true } });
  if (!fine) return NextResponse.json({ error: "Document introuvable" }, { status: 404 });
  const scan = await prisma.emailScan.findFirst({ where: { contraventionId: id }, orderBy: { createdAt: "asc" }, select: { id: true, fileMime: true, parsedData: true } });
  if (!scan) return NextResponse.json({ error: "Aucun document pour ce dossier" }, { status: 404 });
  const rows = await prisma.$queryRaw<{ fileData: Buffer }[]>`SELECT "fileData" FROM "EmailScan" WHERE id=${scan.id} AND "contraventionId"=${id}`;
  if (!rows[0]) return NextResponse.json({ error: "Document introuvable" }, { status: 404 });
  return new NextResponse(new Uint8Array(rows[0].fileData), { headers: {
    "Content-Type": scan.fileMime,
    "Content-Disposition": fineFileDisposition(fineFileName(fine, scan), req.nextUrl.searchParams.get("download") === "1"),
    "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
  } });
}
