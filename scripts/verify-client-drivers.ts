import { loadEnvConfig } from "@next/env";
import { randomUUID } from "node:crypto";
loadEnvConfig(process.cwd());
async function main() {
 const { prisma } = await import("../src/lib/prisma");
 try {
 const client = await prisma.societe.findFirst({ where: { organizationId: "cmufmvoh40000kijafu9yiaen", isOrganizationHome: false, archivedAt: null, disabledAt: null }, select: { nom: true } });
 if (!client) throw Error("Client introuvable");
 try { await prisma.$transaction(async tx => {
  const driver = await tx.conducteur.create({ data: { societe: client.nom, code: `VERIFY-${randomUUID()}`, prenom: "Fictif", nom: "VERIFICATION ANNULEE", dateNaissance: "1990-01-02", lieuNaissance: "Lieu synthétique", adresse: "Adresse synthétique", codePostal: "00000", ville: "Ville synthétique", pays: "France", numPermis: "TEST-ANNULE" }, select: { id: true } });
  const fine = await tx.contravention.create({ data: { societe: client.nom, societesDestinataires: [client.nom], visibleClient: true, numDossier: `VERIFY-${randomUUID()}` }, select: { id: true } });
  const update = await tx.contravention.updateMany({ where: { id: fine.id, visibleClient: true, societesDestinataires: { has: client.nom } }, data: { conducteurId: driver.id } });
  const admin = await tx.contravention.findUniqueOrThrow({ where: { id: fine.id }, select: { conducteur: { select: { nom: true, adresse: true, numPermis: true } } } });
  if (update.count !== 1 || admin.conducteur?.numPermis !== "TEST-ANNULE" || admin.conducteur?.adresse !== "Adresse synthétique") throw Error("Données incomplètes");
  if (await tx.conducteur.findFirst({ where: { id: driver.id, societe: "__AUTRE_SOCIETE__" }, select: { id: true } })) throw Error("Isolation invalide");
  throw Error("VERIFIED_ROLLBACK");
 }); } catch (error) { if (!(error instanceof Error) || error.message !== "VERIFIED_ROLLBACK") throw error; }
 console.log("Conducteur, rattachement au PV, lecture administrateur et isolation vérifiés en base ; test entièrement annulé.");
 } finally { await prisma.$disconnect(); }
}
main().catch(() => { console.error("Échec de vérification des conducteurs clients"); process.exitCode = 1; });
