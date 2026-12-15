import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSociete } from "@/lib/auth";
import { getVisibleSocieteFilter } from "@/lib/org-scope";
import { fineFileDisposition } from "@/lib/fine-file-name";

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const societe = await getSociete();
  if (!societe) return NextResponse.json({ error: "Non connecté" }, { status: 401 });

  const { id } = await params;
  const courrier = await prisma.courrier.findFirst({
    where: { id, ...(await getVisibleSocieteFilter()) },
    select: { fileName: true, fileMime: true },
  });
  if (!courrier) {
    return NextResponse.json({ error: "Courrier introuvable" }, { status: 404 });
  }
  const bytes = await prisma.$queryRaw<{ fileData: Buffer }[]>`SELECT "fileData" FROM "Courrier" WHERE id = ${id}`;
  if (!bytes[0]?.fileData) return NextResponse.json({ error: "Original introuvable" }, { status: 404 });
  const download = request.nextUrl.searchParams.get("download") === "1";
  return new NextResponse(new Uint8Array(bytes[0].fileData), {
    headers: {
      "Content-Type": courrier.fileMime,
      "Content-Disposition": fineFileDisposition(courrier.fileName.replace(/[\r\n"]/g, "_"), download),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
