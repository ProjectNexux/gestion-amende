import { clientDocumentFilter } from "@/lib/client-document-access";
import { clientDownloadName } from "@/lib/client-document-name";
import { fineFileDisposition } from "@/lib/fine-file-name";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSociete } from "@/lib/auth";

export const dynamic = "force-dynamic";

// A client also retains access to its own outgoing uploads.
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const societe = await getSociete();
  if (!societe) return NextResponse.json({ error: "Non connecté" }, { status: 401 });

  const { id } = await params;
  const courrier = await prisma.courrier.findFirst({
    where: { id, OR: [clientDocumentFilter(societe), {societe, visibleClient:true, source:"CLIENT", type:"client_envoi"}] },
    select: { fileName: true, fileMime: true, fileData: true, data: true, type: true, receivedAt: true },
  });
  if (!courrier) {
    return NextResponse.json({ error: "Document introuvable" }, { status: 404 });
  }

  const download = req.nextUrl.searchParams.get("download") === "1";
  const safeName = clientDownloadName(courrier);

  return new NextResponse(new Uint8Array(courrier.fileData), {
    headers: {
      "Content-Type": courrier.fileMime,
      "Content-Disposition": fineFileDisposition(safeName, download),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
