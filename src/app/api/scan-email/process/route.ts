import { isAdminSession } from "@/lib/auth";
import { getVisibleSocieteFilter } from "@/lib/org-scope";
import { NextResponse } from "next/server";
import { drainPendingEmailScans, processPendingEmailScans } from "@/lib/email-process";

export const maxDuration = 300;

export async function POST(request: Request) {
  if (!(await isAdminSession())) return NextResponse.json({ error: "Accès refusé" }, { status: 403 });
  const scope = await getVisibleSocieteFilter();
  const body = await request.json().catch(() => ({}));
  const { id, drain } = body as { id?: string; drain?: boolean };

  const result = drain && !id ? await drainPendingEmailScans(scope) : await processPendingEmailScans(id, [], scope);
  return NextResponse.json(result);
}
