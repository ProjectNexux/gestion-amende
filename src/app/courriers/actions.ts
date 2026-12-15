"use server";

import { getFineAttachment } from "@/lib/fine-attachment";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { isAdminSession, getSociete } from "@/lib/auth";
import { revalidatePath } from "next/cache";
import { notFound } from "next/navigation";
import { getVisibleSocieteFilter, isSocieteVisible } from "@/lib/org-scope";
import { clientDocumentFilter, transmissionTargets } from "@/lib/client-document-access";
import { sendDocumentTransmissionEmail } from "@/lib/user-invitation-email";
import { scanFileName } from "@/lib/scan-file-name";

// Espace client (2026-08-24): mirrors contraventions/actions.ts's toggleVisibleClientAction —
// admin-only, never automatic. A société never sees a courrier unless an admin explicitly
// flips this on for that exact document.
export async function toggleCourrierVisibleClientAction(id: string, next: boolean) {
  const isAdmin = await isAdminSession();
  if (!isAdmin) notFound();

  const result = await prisma.courrier.updateMany({ where: { id, ...(await getVisibleSocieteFilter()) }, data: { visibleClient: next } });
  if (!result.count) notFound();
  revalidatePath("/courriers");
  revalidatePath("/courriers/traitement");
  revalidatePath("/client");
  revalidatePath("/client/courriers");
}

export type NotificationInfo = {
  userId: string;
  email: string;
  prenom: string;
  nom: string;
  status: "envoye" | "echec";
  sentAt: string;
};

export type TransmissionClientInfo = {
  societe: string;
  societes?: string[];
  transmisAt: string;
  transmisPar: string;
  titre?: string | null;
  message?: string | null;
  statutConsultation: "Non consulté" | "Consulté";
  historique: { date: string; action: string }[];
  notifications?: NotificationInfo[];
};

/**
 * Sends one individual notification e-mail per selected recipient (never a single e-mail with
 * multiple `to` addresses — recipients must never see each other's addresses). A send failure
 * for one recipient never blocks the others or the portal transmission itself (PART 5).
 */
export async function sendTransmissionNotifications(
  recipientUserIds: string[],
  societeName: string | string[],
  titre: string,
  message: string | undefined,
  document?: { contraventionId: string }
): Promise<NotificationInfo[]> {
  if (recipientUserIds.length === 0) return [];
  if (!(await isAdminSession())) notFound();
  const names = transmissionTargets(societeName);
  for (const name of names) {
    if (!(await isSocieteVisible(name))) notFound();
  }
  const users = await prisma.user.findMany({
    where: { id: { in: recipientUserIds }, email: { not: null }, isActive: true, societe: { nom: { in: names } } },
    include: { societe: { select: { nom: true } } },
  });

  const attachment = document ? await getFineAttachment(document.contraventionId) : undefined;

  const results: NotificationInfo[] = [];
  for (const u of users) {
    const sentAt = new Date().toISOString();
    try {
      await sendDocumentTransmissionEmail({ to: u.email!, prenom: u.prenom, societeName: u.societe.nom, titre, message, attachment });
      results.push({ userId: u.id, email: u.email!, prenom: u.prenom, nom: u.nom, status: "envoye", sentAt });
    } catch {
      // Never logs the recipient's content, only that the send failed — surfaced in the UI so
      // the admin can "Renvoyer" (never a silent failure).
      results.push({ userId: u.id, email: u.email!, prenom: u.prenom, nom: u.nom, status: "echec", sentAt });
    }
  }
  return results;
}

function revalidateForTransmission(id: string, societe: string) {
  revalidatePath("/courriers");
  revalidatePath("/admin/scans");
  revalidatePath("/client");
  revalidatePath("/client/courriers");
  revalidatePath(`/courriers/${id}`);
}

/**
 * "Transmettre au client" (2026-09-23) — relie un document DÉJÀ existant (jamais de copie) à la
 * sociétés choisies : conserve un seul fichier, enregistre les destinataires explicites et active `visibleClient`.
 * Empêche une double transmission accidentelle : si déjà transmis à la MÊME société, ne fait rien
 * de plus qu'actualiser la note/titre (pas de nouvelle entrée d'historique).
 *
 * `recipientUserIds`/`notifyByEmail` (PART 5): notifications are purely additive/informational —
 * access control uses `visibleClient` and explicit recipients, with a fallback for legacy shares.
 * A notification failure never cancels or rolls back the portal transmission.
 */
export async function transmitCourrierToClientAction(
  courrierId: string,
  targetSociete: string | string[],
  opts: { type?: string; titre?: string; message?: string; recipientUserIds?: string[]; notifyByEmail?: boolean; completeReview?: boolean } = {}
) {
  const isAdmin = await isAdminSession();
  if (!isAdmin) notFound();

  const targets = transmissionTargets(targetSociete);
  for (const name of targets) {
    if (!(await isSocieteVisible(name))) throw new Error("Société introuvable.");
  }

  const courrier = await prisma.courrier.findFirst({
    where: { id: courrierId, ...(await getVisibleSocieteFilter()) },
    select: { data: true, societe: true, visibleClient: true, fileName: true, fileMime: true, type: true },
  });
  if (!courrier) notFound();

  const existingData = (courrier.data as Record<string, unknown>) ?? {};
  const existingTransmission = existingData.transmissionClient as TransmissionClientInfo | undefined;
  const alreadySameTarget = JSON.stringify([...(existingTransmission?.societes ?? [existingTransmission?.societe])].sort()) === JSON.stringify([...targets].sort()) && courrier.visibleClient;
  const original = opts.completeReview && courrier.societe !== targets[0] ? await prisma.emailScan.findFirst({
    where: { courrierId }, orderBy: { createdAt: "asc" }, select: { id: true, receivedAt: true },
  }) : null;
  const fileName = original ? scanFileName({ ...original, societe: targets[0], fileMime: courrier.fileMime }, courrier.type) : courrier.fileName;
  const titre = opts.titre ?? existingTransmission?.titre ?? fileName;

  const notifications =
    opts.notifyByEmail && opts.recipientUserIds?.length
      ? await sendTransmissionNotifications(opts.recipientUserIds, targets, titre, opts.message ?? undefined)
      : [];

  const historique = existingTransmission?.historique ?? [];
  const transmissionClient: TransmissionClientInfo = {
    societe: targets[0],
    societes: targets,
    transmisAt: new Date().toISOString(),
    transmisPar: "Admin",
    titre,
    message: opts.message ?? existingTransmission?.message ?? null,
    statutConsultation: alreadySameTarget ? existingTransmission!.statutConsultation : "Non consulté",
    historique: alreadySameTarget
      ? historique
      : [...historique, { date: new Date().toISOString(), action: `Transmis à ${targets.join(", ")}` }],
    notifications: notifications.length > 0 ? notifications : alreadySameTarget ? existingTransmission?.notifications : [],
  };

  await prisma.courrier.update({
    where: { id: courrierId },
    data: {
      societe: targets[0],
      societesDestinataires: targets,
      visibleClient: true,
      ...(original ? { fileName } : {}),
      ...(opts.type ? { type: opts.type } : {}),
      data: {
        ...existingData,
        transmissionClient,
        ...(opts.completeReview ? { documentReview: { completedAt: transmissionClient.transmisAt } } : {}),
      } as Prisma.InputJsonValue,
    },
  });

  revalidateForTransmission(courrierId, targets[0]);
  if (opts.completeReview) revalidatePath("/courriers/traitement");
}

/** Re-sends the notification only to recipients whose last attempt failed — never re-sends to
 * ones that already succeeded, never touches the portal transmission itself. */
export async function resendFailedCourrierNotificationsAction(courrierId: string) {
  const isAdmin = await isAdminSession();
  if (!isAdmin) notFound();

  const courrier = await prisma.courrier.findFirst({ where: { id: courrierId, ...(await getVisibleSocieteFilter()) }, select: { data: true, societe: true } });
  if (!courrier) notFound();
  const existingData = (courrier.data as Record<string, unknown>) ?? {};
  const existingTransmission = existingData.transmissionClient as TransmissionClientInfo | undefined;
  if (!existingTransmission?.notifications) return;

  const failedIds = existingTransmission.notifications.filter((n) => n.status === "echec").map((n) => n.userId);
  if (failedIds.length === 0) return;

  const retried = await sendTransmissionNotifications(failedIds, existingTransmission.societes ?? [courrier.societe], existingTransmission.titre ?? "Document", existingTransmission.message ?? undefined);
  const retriedIds = new Set(retried.map((r) => r.userId));
  const notifications = [...existingTransmission.notifications.filter((n) => !retriedIds.has(n.userId)), ...retried];

  await prisma.courrier.update({
    where: { id: courrierId },
    data: { data: { ...existingData, transmissionClient: { ...existingTransmission, notifications } } as Prisma.InputJsonValue },
  });
  revalidateForTransmission(courrierId, courrier.societe);
}

/** Retire un document du portail client sans le supprimer ni perdre l'historique de transmission. */
export async function retirerDuPortailClientAction(courrierId: string) {
  const isAdmin = await isAdminSession();
  if (!isAdmin) notFound();

  const courrier = await prisma.courrier.findFirst({ where: { id: courrierId, ...(await getVisibleSocieteFilter()) }, select: { data: true, societe: true } });
  if (!courrier) notFound();
  const existingData = (courrier.data as Record<string, unknown>) ?? {};
  const existingTransmission = existingData.transmissionClient as TransmissionClientInfo | undefined;

  await prisma.courrier.update({
    where: { id: courrierId },
    data: {
      visibleClient: false,
      data: (existingTransmission
        ? {
            ...existingData,
            transmissionClient: {
              ...existingTransmission,
              historique: [...existingTransmission.historique, { date: new Date().toISOString(), action: "Retiré du portail client" }],
            },
          }
        : existingData) as Prisma.InputJsonValue,
    },
  });

  revalidateForTransmission(courrierId, courrier.societe);
}

/** Marque le document comme consulté par le client — appelé depuis le portail client à l'ouverture. */
export async function marquerConsulteParClientAction(courrierId: string) {
  const societe = await getSociete();
  if (!societe) notFound();

  const courrier = await prisma.courrier.findFirst({ where: { id: courrierId, ...clientDocumentFilter(societe) }, select: { data: true } });
  if (!courrier) notFound();

  const existingData = (courrier.data as Record<string, unknown>) ?? {};
  const existingTransmission = existingData.transmissionClient as TransmissionClientInfo | undefined;
  if (!existingTransmission || existingTransmission.statutConsultation === "Consulté") return;

  await prisma.courrier.update({
    where: { id: courrierId },
    data: { data: { ...existingData, transmissionClient: { ...existingTransmission, statutConsultation: "Consulté" } } as Prisma.InputJsonValue },
  });
}

