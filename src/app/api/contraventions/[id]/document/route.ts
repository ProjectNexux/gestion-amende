import { NextRequest, NextResponse } from "next/server";
import { isAdminSession } from "@/lib/auth";
import { getFineAttachment } from "@/lib/fine-attachment";
import { fineFileDisposition } from "@/lib/fine-file-name";
export const dynamic = "force-dynamic";
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await isAdminSession())) return NextResponse.json({ error: "Accès refusé" }, { status: 403 });
  try {
    const { id } = await params, file = await getFineAttachment(id);
    return new NextResponse(new Uint8Array(file.content), { headers: { "Content-Type": file.contentType, "Content-Disposition": fineFileDisposition(file.filename, req.nextUrl.searchParams.get("download") === "1"), "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
  } catch { return NextResponse.json({ error: "Avis original introuvable" }, { status: 404 }); }
}
