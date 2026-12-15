import Link from "next/link";
import { notFound } from "next/navigation";
import { requireSociete } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { CLIENT_DRIVER_SELECT } from "@/lib/client-driver-fields";
import { ClientDriverForm } from "../ClientDriverForm";
export const dynamic = "force-dynamic";
export default async function ClientDriverPage({ params }: { params: Promise<{ id: string }> }) {
  const societe = await requireSociete(), { id } = await params;
  const driver = await prisma.conducteur.findFirst({ where: { id, societe }, select: CLIENT_DRIVER_SELECT });
  if (!driver) notFound();
  return <div className="space-y-5"><Link href="/client/conducteurs" className="text-sm text-teal-700">← Mes conducteurs</Link><h1 className="text-2xl font-semibold">{driver.prenom} {driver.nom}</h1><div className="card p-5"><ClientDriverForm driverId={id} initial={driver} /></div></div>;
}
