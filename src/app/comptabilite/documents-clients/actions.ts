"use server";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getUserId } from "@/lib/auth";
import { getCurrentOrganizationId } from "@/lib/org-scope";
import { accountingDocumentMime, isAccountingDocumentCategory, MAX_ACCOUNTING_DOCUMENT_SIZE } from "@/lib/accounting-documents";

export async function uploadAccountingClientDocument(data: FormData): Promise<{ error?: string; saved?: boolean }> {
  const organizationId = await getCurrentOrganizationId();
  if (!organizationId) return { error: "Accès refusé." };
  const societeId = data.get("societeId"), category = data.get("category"), file = data.get("file");
  if (typeof societeId !== "string" || typeof category !== "string" || !isAccountingDocumentCategory(category)) return { error: "Choisissez un client et un type de document." };
  if (!(file instanceof File) || !file.size || file.size > MAX_ACCOUNTING_DOCUMENT_SIZE) return { error: "Joignez un fichier PDF, JPG ou PNG de 4 Mo maximum." };
  const client = await prisma.societe.findFirst({ where: { id: societeId, organizationId, isOrganizationHome: false }, select: { id: true } });
  if (!client) return { error: "Client introuvable." };
  const bytes = Buffer.from(await file.arrayBuffer());
  const fileMime = accountingDocumentMime(bytes);
  if (!fileMime) return { error: "Format non pris en charge. Utilisez un PDF, JPG ou PNG." };
  const fileName = file.name.replace(/[\x00-\x1f\x7f/\\]/g, "_").slice(0, 180) || "document";
  try {
    await prisma.accountingClientDocument.create({ data: { organizationId, societeId, category, fileName, fileMime, fileSize: bytes.length, fileData: bytes, uploadedBy: await getUserId() } });
    revalidatePath("/comptabilite/documents-clients");
    return { saved: true };
  } catch { return { error: "Le document n’a pas pu être enregistré. Réessayez dans quelques instants." }; }
}
