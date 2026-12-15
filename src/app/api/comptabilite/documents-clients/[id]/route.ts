import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentOrganizationId } from "@/lib/org-scope";
export const dynamic = "force-dynamic";
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const organizationId = await getCurrentOrganizationId();
  if (!organizationId) return NextResponse.json({ error: "Accès refusé" }, { status: 403 });
  const { id } = await params;
  const doc = await prisma.accountingClientDocument.findFirst({ where: { id, organizationId }, select: { societeId: true, fileName: true, fileMime: true } });
  if (!doc || !(await prisma.societe.findFirst({ where: { id: doc.societeId, organizationId, isOrganizationHome: false }, select: { id: true } }))) return NextResponse.json({ error: "Document introuvable" }, { status: 404 });
  const rows = await prisma.$queryRaw<{ fileData: Buffer }[]>`SELECT "fileData" FROM "AccountingClientDocument" WHERE id = ${id} AND "organizationId" = ${organizationId}`;
  if (!rows[0]) return NextResponse.json({ error: "Document introuvable" }, { status: 404 });
  const fileName = doc.fileName.replace(/[^\x20-\x7e]|["\\]/g, "_");
  const download = request.nextUrl.searchParams.get("download") === "1";
  return new NextResponse(new Uint8Array(rows[0].fileData), { headers: {
    "Content-Type": doc.fileMime,
    "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${fileName}"; filename*=UTF-8''${encodeURIComponent(doc.fileName)}`,
    "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
  } });
}
