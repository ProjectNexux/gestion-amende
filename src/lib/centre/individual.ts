import type { Prisma } from "@prisma/client";
import type { TransmissionClientInfo } from "@/app/courriers/actions";
import { getUserId } from "@/lib/auth";
import { getVisibleSocieteFilter, requireOrganizationId } from "@/lib/org-scope";
import { courrierTypeLabel } from "@/lib/courriers";
import { prisma } from "@/lib/prisma";
import { dispatch, enqueue, type NotificationPlan } from "./outbox";
import { urgent } from "./rules";
import type { NoticeDoc } from "./daily";

type Context = { org: string; actor: string };
type Options = { notifyByEmail?: boolean; recipientUserIds?: string[] };
const text = (value: unknown) => typeof value === "string" ? value.trim() : "";

async function context(): Promise<Context> {
  const org = await requireOrganizationId();
  const actor = await getUserId();
  if (!actor) throw Error("Session expirée.");
  return { org, actor };
}

export function fineNotice(id: string, fine: { numAvis: string | null; numDossier: string; dateLimitePaiement: string | null }) {
  return { id, kind: "pv", label: "Contravention", ref: text(fine.numAvis) || fine.numDossier, due: text(fine.dateLimitePaiement) };
}

export function courrierNotice(id: string, type: string, data: Record<string, unknown>) {
  return { id, kind: "courrier", label: courrierTypeLabel(type),
    ref: text(data.reference) || text(data.referenceAssureur), due: text(data.echeance) || text(data.dateEcheance) };
}

async function prepare(tx: Prisma.TransactionClient, ctx: Context, companies: string[], doc: NoticeDoc): Promise<NotificationPlan> {
  const rows = companies.map(company => ({ ...doc, company, urgent: urgent(doc.due || "") }));
  return enqueue(tx, ctx.org, ctx.actor, rows);
}

// Resolve the actor outside the transaction. Only the server builds a notice from the saved document.
export async function planNotification(opts: Options, targets: string[]) {
  if (opts.notifyByEmail !== true) return;
  const ctx = await context();
  return async (tx: Prisma.TransactionClient, doc: NoticeDoc) => {
    let companies = targets;
    // Older open tabs may have opted in for a subset of the companies only.
    if (opts.recipientUserIds !== undefined) {
      const selected = await tx.user.findMany({
        where: { id: { in: opts.recipientUserIds }, isActive: true, email: { not: null },
          societe: { organizationId: ctx.org, nom: { in: targets } } },
        select: { societe: { select: { nom: true } } },
      });
      companies = targets.filter(name => selected.some(u => u.societe.nom === name));
    }
    return prepare(tx, ctx, companies, doc);
  };
}

// Never pass regular notices to dispatch here, even when confirmation straddles the 18:00 cutoff.
export async function finishNotification(plan?: NotificationPlan) {
  if (!plan) return;
  const warnings: string[] = [];
  if (plan.missing.length) warnings.push("Portail uniquement pour " + plan.missing.join(", ") + ". Vérifiez l’adresse de transmission.");
  const alerts = plan.pending.filter(n => n.immediate);
  if (alerts.length) {
    try {
      if ((await dispatch(alerts)).failed) warnings.push("Envoi urgent non confirmé. Consultez le journal.");
    } catch {
      warnings.push("Vérifiez le statut de l’alerte dans le journal avant toute relance.");
    }
  }
  return warnings.join(" ") || undefined;
}

// Old per-user failures may only be retried for current, explicitly authorised companies.
// An earlier success for that company already covers this document.
export async function retryNotification(kind: "pv" | "courrier", id: string) {
  const ctx = await context();
  const where = { id, ...await getVisibleSocieteFilter(), visibleClient: true };
  const plan = await prisma.$transaction(async tx => {
    const select = { updatedAt: true, societesDestinataires: true };
    const item = kind === "pv"
      ? await tx.contravention.findFirst({ where, select: { ...select, transmissionClient: true, numAvis: true, numDossier: true, dateLimitePaiement: true } })
      : await tx.courrier.findFirst({ where, select: { ...select, data: true, type: true } });
    if (!item) throw Error("Ce document n’est plus disponible sur le portail.");
    const data = "data" in item ? item.data as Record<string, unknown> : {};
    const info = ("transmissionClient" in item ? item.transmissionClient : data?.transmissionClient) as TransmissionClientInfo | null;
    if (!Array.isArray(info?.notifications) || !info.notifications.some(n => n.status === "echec")) return;
    const names = item.societesDestinataires.filter(name => (info.societes ?? [info.societe]).includes(name));
    const users = await tx.user.findMany({
      where: { id: { in: info.notifications.map(n => n.userId) }, societe: { organizationId: ctx.org, nom: { in: names } } },
      select: { id: true, isActive: true, email: true, societe: { select: { nom: true } } },
    });
    const covered = new Set(info.notifications.filter(n => n.status !== "echec").map(n => users.find(u => u.id === n.userId)?.societe.nom));
    const failed = users.filter(u => u.isActive && u.email && info.notifications!.some(n => n.status === "echec" && n.userId === u.id && n.email === u.email));
    const companies = names.filter(name => !covered.has(name) && failed.some(u => u.societe.nom === name));
    const doc = "data" in item ? courrierNotice(id, item.type, data) : fineNotice(id, item);
    const result = await prepare(tx, ctx, companies, doc);
    const notifications = info.notifications.map(n => {
      const name = failed.find(u => u.id === n.userId)?.societe.nom;
      if (n.status !== "echec" || !name || result.missing.includes(name)) return n;
      return { ...n, status: covered.has(name) ? "couvert" : "regroupe" };
    });
    if (notifications.every((n, index) => n === info.notifications![index])) return result;
    const updated = { ...info, notifications } as unknown as Prisma.InputJsonValue;
    const current = { ...where, updatedAt: item.updatedAt };
    const saved = "data" in item
      ? await tx.courrier.updateMany({ where: current, data: { data: { ...data, transmissionClient: updated } as Prisma.InputJsonValue } })
      : await tx.contravention.updateMany({ where: current, data: { transmissionClient: updated } });
    if (saved.count !== 1) throw Error("Le document a changé. Actualisez la fiche.");
    return result;
  });
  return finishNotification(plan);
}

