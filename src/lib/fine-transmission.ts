import { fineDeliveryStatus } from "@/lib/fine-delivery-status";
import type { PrismaClient, Prisma } from "@prisma/client";
import type { TransmissionClientInfo } from "@/app/courriers/actions";

export function availableFineNumber(current: string, occupied: string[]) {
  const used = new Set(occupied);
  if (!used.has(current)) return current;
  const standard = current.match(/^(PV-\d{4}-)(\d+)$/);
  if (standard) {
    let maximum = Number(standard[2]);
    for (const number of used) { const match = number.match(/^(PV-\d{4}-)(\d+)$/); if (match?.[1] === standard[1]) maximum = Math.max(maximum, Number(match[2])); }
    return `${standard[1]}${String(maximum + 1).padStart(3, "0")}`;
  }
  let index = 2;
  while (used.has(`${current}-${index}`)) index++;
  return `${current}-${index}`;
}

/** Commit portal access and unique numbering before any e-mail can be sent. */
export async function persistFineTransmission(
  client: Pick<PrismaClient, "$transaction">,
  id: string,
  targets: string[],
  scope: Prisma.ContraventionWhereInput,
  opts: { titre?: string; message?: string; onlyIfUnsent?: boolean },
  queue?: (tx: Prisma.TransactionClient, fine: { numDossier: string; numAvis: string | null; dateLimitePaiement: string | null }) => Promise<void>,
) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await client.$transaction(async tx => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`fine-transmission:${id}`}))`;
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${targets[0]}))`;
        const existing = await tx.contravention.findFirst({ where: { id, ...scope }, select: {
          numDossier: true, transmissionClient: true, visibleClient: true, societesDestinataires: true,
          vehicule: { select: { societe: true } }, conducteur: { select: { societe: true } },
        } });
        if (!existing) throw Error("FINE_NOT_FOUND");
        if (opts.onlyIfUnsent && fineDeliveryStatus(existing).sent) return { numDossier: existing.numDossier, transmission: null, renumbered: false, skipped: true as const };
        const occupied = await tx.contravention.findMany({ where: { societe: targets[0], id: { not: id } }, select: { numDossier: true } });
        const numDossier = availableFineNumber(existing.numDossier, occupied.map(item => item.numDossier));
        const previous = existing.transmissionClient as TransmissionClientInfo | null;
        const same = !!previous && existing.visibleClient && JSON.stringify([...(previous.societes ?? [previous.societe])].sort()) === JSON.stringify([...targets].sort());
        const history = Array.isArray(previous?.historique) ? previous.historique : [];
        const transmission: TransmissionClientInfo = {
          societe: targets[0], societes: targets, transmisAt: new Date().toISOString(), transmisPar: "Admin",
          titre: opts.titre ?? previous?.titre ?? numDossier,
          message: opts.message ?? previous?.message ?? null,
          statutConsultation: same ? previous!.statutConsultation : "Non consulté",
          historique: [ ...history,
            ...(numDossier !== existing.numDossier ? [{ date: new Date().toISOString(), action: `Référence ${existing.numDossier} remplacée par ${numDossier} : numéro déjà utilisé chez le destinataire` }] : []),
            ...(!same ? [{ date: new Date().toISOString(), action: `Transmis à ${targets.join(", ")}` }] : []),
          ],
          notifications: same ? previous?.notifications ?? [] : [],
        };
        const saved = await tx.contravention.update({ where: { id }, data: {
          societe: targets[0], numDossier, societesDestinataires: targets, visibleClient: true,
          transmissionClient: transmission as unknown as Prisma.InputJsonValue,
          ...(existing.vehicule && existing.vehicule.societe !== targets[0] ? { vehiculeId: null } : {}),
          ...(existing.conducteur && existing.conducteur.societe !== targets[0] ? { conducteurId: null } : {}),
        }, select: { numDossier: true, numAvis: true, dateLimitePaiement: true } });
        if (queue) await queue(tx, saved);
        return { numDossier, transmission, renumbered: numDossier !== existing.numDossier, skipped: false as const };
      }, { timeout: 30000 });
    } catch (error) {
      if (attempt < 2 && error && typeof error === "object" && "code" in error && error.code === "P2002") continue;
      throw error;
    }
  }
  throw Error("TRANSMISSION_UNAVAILABLE");
}
