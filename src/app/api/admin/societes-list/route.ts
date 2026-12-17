import { transmissionAddress } from "@/lib/centre/daily";
import { NextResponse } from "next/server";
import { isAdminSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getVisibleSocieteNames } from "@/lib/org-scope";

/** Admin-only société picker list, used by the "Transmettre au client" modal. */
export async function GET(request: Request) {
  const isAdmin = await isAdminSession();
  if (!isAdmin) return NextResponse.json({ error: "Accès refusé" }, { status: 403 });

  const names = await getVisibleSocieteNames();
  const societes = await prisma.societe.findMany({
    where: { isOrganizationHome: false, archivedAt: null, ...(names === "all-own-societe" ? {} : { nom: { in: names } }) },
    orderBy: { nom: "asc" },
    select: { nom: true, emailTransmission: true, disabledAt: true },
  });

  const contacts = new URL(request.url).searchParams.get("notifications") === "1";
  const list = societes.map(s => contacts
    ? { name: s.nom, canNotify: !s.disabledAt && !!transmissionAddress(s.emailTransmission) }
    : s.nom);
  return NextResponse.json(list, { headers: { "Cache-Control": "private, no-store" } });
}
