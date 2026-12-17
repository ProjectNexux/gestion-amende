import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireSociete, isAdminSession } from "@/lib/auth";
import { getVisibleSocieteFilter } from "@/lib/org-scope";
import { fineDeliveryStatus } from "@/lib/fine-delivery-status";
import { FineBatchWorkspace } from "./FineBatchWorkspace";
export const dynamic = "force-dynamic";
export default async function FineQueuePage() {
  await requireSociete();
  if (!(await isAdminSession())) redirect("/contraventions");
  const rows = await prisma.contravention.findMany({ where: await getVisibleSocieteFilter(), orderBy: [{ createdAt: "desc" }, { id: "asc" }], select: { id: true, numDossier: true, societe: true, numAvis: true, immatriculationOcr: true, natureInfraction: true, dateInfraction: true, montantAmende: true, transmissionClient: true, societesDestinataires: true, visibleClient: true } });
  const items = rows.map(row => ({ ...row, delivery: fineDeliveryStatus(row), sent: fineDeliveryStatus(row).sent, transmissionClient: undefined, societesDestinataires: undefined }));
  return <div className="min-w-0 space-y-4"><Link href="/contraventions" className="btn-secondary">← Retour au suivi</Link><div><h1 className="text-2xl font-semibold">Traitement en série</h1><p className="mt-1 text-sm text-slate-500">Vérifiez les avis à la suite, puis sélectionnez les dossiers à transmettre ensemble.</p></div><FineBatchWorkspace items={items} /></div>;
}
