"use server";
import { isAdminSession } from "@/lib/auth";
import { getVisibleSocieteFilter } from "@/lib/org-scope";
import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { safeFineFileName } from "@/lib/fine-file-name";
export async function renameFineFile(id: string, data: FormData): Promise<{ saved?: boolean; error?: string }> {
  if (typeof id !== "string" || !id.trim()) return { error: "Dossier invalide." };
  if (!(await isAdminSession())) return { error: "Accès refusé." };
  const fine = await prisma.contravention.findFirst({ where: { id, ...(await getVisibleSocieteFilter()) }, select: { id: true } });
  if (!fine) return { error: "Dossier introuvable." };
  const automatic = data.get("mode") === "auto", name = data.get("fileName");
  if (!automatic && (typeof name !== "string" || !name.trim() || name.length > 200)) return { error: "Saisissez un nom de fichier de 200 caractères maximum." };
  try {
    const scans = await prisma.emailScan.findMany({ where: { contraventionId: id }, select: { id: true, fileMime: true, parsedData: true } });
    if (!scans.length) return { error: "Aucun avis joint à renommer." };
    await prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'fine-file:' + id}))`;
      const latest = await tx.emailScan.findMany({ where: { contraventionId: id }, select: { id: true, fileMime: true, parsedData: true } });
      for (const scan of latest) {
        let metadata: Record<string, unknown> = {};
        try { const value = JSON.parse(scan.parsedData ?? "{}"); if (value && typeof value === "object" && !Array.isArray(value)) metadata = value; } catch { /* legacy metadata */ }
        if (automatic) delete metadata.fineDisplayFileName;
        else metadata.fineDisplayFileName = safeFineFileName(name as string, scan.fileMime);
        await tx.emailScan.update({ where: { id: scan.id }, data: { parsedData: JSON.stringify(metadata) } });
      }
    });
    revalidatePath(`/contraventions/${id}`); revalidatePath(`/client/contraventions/${id}`); revalidatePath("/admin/scans");
    return { saved: true };
  } catch { return { error: "Le nom n’a pas pu être enregistré. Réessayez." }; }
}
