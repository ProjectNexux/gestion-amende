import { loadEnvConfig } from "@next/env";
import { randomUUID } from "node:crypto";
loadEnvConfig(process.cwd());
async function main() {
  const { prisma } = await import("../src/lib/prisma");
  try {
    await prisma.$executeRawUnsafe('CREATE TABLE IF NOT EXISTS "AccountingClientDocument" ("id" TEXT NOT NULL PRIMARY KEY, "organizationId" TEXT NOT NULL, "societeId" TEXT NOT NULL, "category" TEXT NOT NULL, "fileName" TEXT NOT NULL, "fileMime" TEXT NOT NULL, "fileSize" INTEGER NOT NULL, "fileData" BYTEA NOT NULL, "uploadedBy" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP)');
    await prisma.$executeRawUnsafe('CREATE INDEX IF NOT EXISTS "AccountingClientDocument_organizationId_societeId_createdAt_idx" ON "AccountingClientDocument" ("organizationId", "societeId", "createdAt")');
    const client = await prisma.societe.findFirst({ where: { organizationId: "cmufmvoh40000kijafu9yiaen", isOrganizationHome: false }, select: { id: true, organizationId: true } });
    if (!client?.organizationId) throw Error("Client de vérification introuvable");
    const original = Buffer.from("%PDF-1.7\nSynthetic attachment verification");
    try {
      await prisma.$transaction(async tx => {
        const id = randomUUID();
        await tx.accountingClientDocument.create({ data: { id, organizationId: client.organizationId!, societeId: client.id, category: "kbis", fileName: "verification-annulee.pdf", fileMime: "application/pdf", fileSize: original.length, fileData: original } });
        const metadata = await tx.accountingClientDocument.findFirst({ where: { id, organizationId: client.organizationId! }, select: { societeId: true } });
        const file = await tx.$queryRaw<{ fileData: Buffer }[]>`SELECT "fileData" FROM "AccountingClientDocument" WHERE id=${id} AND "organizationId"=${client.organizationId}`;
        if (metadata?.societeId !== client.id || !Buffer.from(file[0].fileData).equals(original)) throw Error("Contenu différent");
        if (await tx.accountingClientDocument.findFirst({ where: { id, organizationId: "__autre_organisation__" }, select: { id: true } })) throw Error("Isolation invalide");
        throw Error("VERIFIED_ROLLBACK");
      });
    } catch (error) { if (!(error instanceof Error) || error.message !== "VERIFIED_ROLLBACK") throw error; }
    console.log("Table prête. Ajout, rattachement client, isolation et lecture des octets vérifiés, puis transaction annulée.");
  } finally { await prisma.$disconnect(); }
}
main().catch(() => { console.error("Configuration des documents clients impossible"); process.exitCode = 1; });
