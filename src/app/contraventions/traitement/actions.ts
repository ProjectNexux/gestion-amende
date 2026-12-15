"use server";
import { prisma } from "@/lib/prisma";
import { requireSociete, isAdminSession } from "@/lib/auth";
import { getVisibleSocieteFilter } from "@/lib/org-scope";
import { fineFileName } from "@/lib/fine-file-name";

export async function loadQueueFine(id: string) {
  await requireSociete();
  if (!(await isAdminSession())) throw Error("Accès refusé");
  const scope = await getVisibleSocieteFilter();
  const fine = await prisma.contravention.findFirst({ where: { id, ...scope } });
  if (!fine) throw Error("Dossier indisponible dans votre organisation");
  const vehicles = await prisma.vehicule.findMany({ where: { societe: fine.societe }, select: { id: true, immatriculation: true }, orderBy: { immatriculation: "asc" } });
  const drivers = await prisma.conducteur.findMany({ where: { societe: fine.societe }, select: { id: true, prenom: true, nom: true }, orderBy: { nom: "asc" } });
  const scan = await prisma.emailScan.findFirst({ where: { contraventionId: id }, orderBy: { createdAt: "asc" }, select: { fileName: true, fileMime: true, parsedData: true } });
  return { fine, vehicles: vehicles.map(v => ({ id: v.id, label: v.immatriculation })), drivers: drivers.map(d => ({ id: d.id, label: `${d.prenom} ${d.nom}` })), document: scan ? { name: fineFileName(fine, scan), mime: scan.fileMime } : null };
}
