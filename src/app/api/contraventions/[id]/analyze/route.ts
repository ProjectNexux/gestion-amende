import { NextResponse } from "next/server";
import { isAdminSession } from "@/lib/auth";
import { getVisibleSocieteFilter } from "@/lib/org-scope";
import { enrichFineFromScan } from "@/lib/fine-enrichment";
export const maxDuration = 300;
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await isAdminSession())) return NextResponse.json({ error: "Accès refusé" }, { status: 403 });
  try { const { id } = await params; return NextResponse.json(await enrichFineFromScan(id, await getVisibleSocieteFilter(), true)); }
  catch { return NextResponse.json({ error: "Dossier introuvable ou lecture indisponible." }, { status: 404 }); }
}
