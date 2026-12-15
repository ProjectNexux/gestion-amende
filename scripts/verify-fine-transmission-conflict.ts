import { loadEnvConfig } from "@next/env";
loadEnvConfig(process.cwd());
async function main() {
  const { prisma } = await import("../src/lib/prisma");
  const { persistFineTransmission } = await import("../src/lib/fine-transmission");
  try {
    const source = await prisma.contravention.findFirst({ where: { societe: "Mon espace", numDossier: "PV-2026-025" }, select: { id: true, societe: true, numDossier: true } });
    if (!source) throw Error("Dossier de vérification introuvable");
    const target = await prisma.societe.findFirst({ where: { nom: "Nexroute", organizationId: "cmufmvoh40000kijafu9yiaen" }, select: { nom: true } });
    if (!target) throw Error("Société de vérification introuvable");
    const originals = await prisma.emailScan.count({ where: { contraventionId: source.id } });
    try {
      await prisma.$transaction(async tx => {
        const facade = { $transaction: async (fn: (transaction: typeof tx) => Promise<unknown>) => fn(tx) };
        const result = await persistFineTransmission(facade as never, source.id, [target.nom], { societe: source.societe }, {});
        if (!result.renumbered || result.numDossier === source.numDossier) throw Error("Conflit non résolu");
        const saved = await tx.contravention.findUniqueOrThrow({ where: { id: source.id }, select: { societe: true, numDossier: true, visibleClient: true, societesDestinataires: true } });
        if (saved.societe !== target.nom || !saved.visibleClient || saved.numDossier !== result.numDossier || !saved.societesDestinataires.includes(target.nom)) throw Error("Transmission incomplète");
        if (await tx.emailScan.count({ where: { contraventionId: source.id } }) !== originals) throw Error("Pièce jointe modifiée");
        throw Error("VERIFIED_ROLLBACK");
      }, { timeout: 30000 });
    } catch (error) { if (!(error instanceof Error) || error.message !== "VERIFIED_ROLLBACK") throw error; }
    const after = await prisma.contravention.findUniqueOrThrow({ where: { id: source.id }, select: { societe: true, numDossier: true } });
    if (after.societe !== source.societe || after.numDossier !== source.numDossier) throw Error("Annulation invalide");
    console.log("Conflit réel reproduit et résolu ; référence disponible, accès client et pièce jointe vérifiés. Transaction annulée, aucun mail envoyé.");
  } finally { await prisma.$disconnect(); }
}
main().catch(() => { console.error("Échec de vérification du conflit de transmission"); process.exitCode = 1; });
