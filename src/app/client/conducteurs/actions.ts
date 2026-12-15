"use server";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { requireSociete } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { clientDocumentFilter } from "@/lib/client-document-access";
import { CLIENT_DRIVER_FIELDS, type ClientDriverValues } from "@/lib/client-driver-fields";

export type ClientDriverResult = { error?: string; saved?: boolean };
function text(data: FormData, key: string) { const value = data.get(key); return typeof value === "string" ? value.trim() : ""; }
function refresh(id?: string) {
  for (const path of ["/client/conducteurs", "/client/contraventions", "/conducteurs", "/contraventions"]) revalidatePath(path);
  if (id) { revalidatePath(`/client/contraventions/${id}`); revalidatePath(`/contraventions/${id}`); }
}
export async function saveClientDriver(data: FormData): Promise<ClientDriverResult> {
  const societe = await requireSociete();
  const driverId = text(data, "driverId"), fineId = text(data, "contraventionId");
  const fields: ClientDriverValues = {};
  for (const field of CLIENT_DRIVER_FIELDS) {
    const value = text(data, field.name);
    if (value.length > (field.name === "adresse" ? 500 : 150)) return { error: "Une information est trop longue." };
    fields[field.name] = value || null;
  }
  if (!fields.nom || !fields.prenom) return { error: "Renseignez le nom et le prénom du conducteur." };
  for (const key of ["dateNaissance", "dateObtention"] as const) {
    const date = fields[key];
    if (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date || date > new Date().toISOString().slice(0, 10))) return { error: "Vérifiez les dates renseignées." };
  }
  if (fields.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.email)) return { error: "Vérifiez l’adresse e-mail." };
  try {
    await prisma.$transaction(async tx => {
      const company = await tx.societe.findFirst({ where: { nom: societe, archivedAt: null, disabledAt: null }, select: { id: true } });
      if (!company) throw Error("CLIENT_ACCESS");
      if (fineId && !(await tx.contravention.findFirst({ where: { id: fineId, ...clientDocumentFilter(societe) }, select: { id: true } }))) throw Error("CLIENT_ACCESS");
      if (driverId && !(await tx.conducteur.findFirst({ where: { id: driverId, societe }, select: { id: true } }))) throw Error("CLIENT_ACCESS");
      const driver = driverId
        ? await tx.conducteur.update({ where: { id: driverId }, data: { ...fields, nom: fields.nom!, prenom: fields.prenom! }, select: { id: true } })
        : await tx.conducteur.create({ data: { ...fields, nom: fields.nom!, prenom: fields.prenom!, societe, code: `COND-${randomUUID().slice(0, 8).toUpperCase()}` }, select: { id: true } });
      if (fineId) {
        const changed = await tx.contravention.updateMany({ where: { id: fineId, ...clientDocumentFilter(societe) }, data: { conducteurId: driver.id } });
        if (!changed.count) throw Error("CLIENT_ACCESS");
      }
      await tx.societeAudit.create({ data: { societeId: company.id, action: "conducteur_renseigne", details: fineId ? `Conducteur ${driver.id} — dossier ${fineId}` : `Conducteur ${driver.id}`, acteur: "Portail société" } });
    });
  } catch (error) { return { error: error instanceof Error && error.message === "CLIENT_ACCESS" ? "Conducteur ou dossier inaccessible pour votre société." : "Enregistrement impossible. Réessayez dans quelques instants." }; }
  refresh(fineId);
  if (driverId) { revalidatePath(`/client/conducteurs/${driverId}`); revalidatePath(`/conducteurs/${driverId}`); }
  return { saved: true };
}

export async function assignClientDriver(fineId: string, data: FormData): Promise<ClientDriverResult> {
  const societe = await requireSociete();
  const driverId = text(data, "conducteurId");
  if (!driverId) return { error: "Sélectionnez un conducteur ou ajoutez-en un nouveau." };
  try {
    await prisma.$transaction(async tx => {
      const driver = await tx.conducteur.findFirst({ where: { id: driverId, societe }, select: { id: true } });
      const company = await tx.societe.findFirst({ where: { nom: societe, archivedAt: null, disabledAt: null }, select: { id: true } });
      if (!driver || !company) throw Error("CLIENT_ACCESS");
      const updated = await tx.contravention.updateMany({ where: { id: fineId, ...clientDocumentFilter(societe) }, data: { conducteurId: driver.id } });
      if (!updated.count) throw Error("CLIENT_ACCESS");
      await tx.societeAudit.create({ data: { societeId: company.id, action: "conducteur_renseigne", details: `Conducteur ${driver.id} — dossier ${fineId}`, acteur: "Portail société" } });
    });
  } catch { return { error: "Le conducteur ou la contravention n’est pas accessible à votre société." }; }
  refresh(fineId);
  return { saved: true };
}
