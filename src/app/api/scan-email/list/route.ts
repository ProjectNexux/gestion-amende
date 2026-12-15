import { NextResponse } from "next/server";
import { getSociete } from "@/lib/auth";
import { getVisibleSocieteFilter } from "@/lib/org-scope";
import { getReceivedScans } from "@/lib/received-scans";

export async function GET() {
  if (!(await getSociete())) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  return NextResponse.json(await getReceivedScans(await getVisibleSocieteFilter()));
}
