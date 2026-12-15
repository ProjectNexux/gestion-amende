import { prisma } from "@/lib/prisma";
import { getVisibleSocieteFilter } from "@/lib/org-scope";
import { fineFileName } from "@/lib/fine-file-name";
import type { MailAttachment } from "@/lib/mailer";
export async function getFineAttachment(id: string): Promise<MailAttachment> {
  if (typeof id !== "string" || !id.trim()) throw Error("Contravention invalide.");
  const fine = await prisma.contravention.findFirst({ where: { id, ...(await getVisibleSocieteFilter()) }, select: { id: true, societe: true, numDossier: true, numAvis: true, immatriculationOcr: true, dateInfraction: true } });
  if (!fine) throw Error("Contravention inaccessible.");
  const scan = await prisma.emailScan.findFirst({ where: { contraventionId: id }, orderBy: { createdAt: "asc" }, select: { id: true, fileMime: true, parsedData: true } });
  if (!scan) throw Error("Aucun avis original joint à cette contravention.");
  const rows = await prisma.$queryRaw<{ fileData: Buffer }[]>`SELECT "fileData" FROM "EmailScan" WHERE id=${scan.id} AND "contraventionId"=${id}`;
  if (!rows[0]?.fileData?.length) throw Error("Le fichier original est indisponible.");
  return { filename: fineFileName(fine, scan), content: Buffer.from(rows[0].fileData), contentType: scan.fileMime };
}
