"use server";

import { planNotification, finishNotification, courrierNotice, retryNotification } from "@/lib/centre/individual";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { isAdminSession, getSociete } from "@/lib/auth";
import { revalidatePath } from "next/cache";
import { notFound } from "next/navigation";
import { getVisibleSocieteFilter, isSocieteVisible } from "@/lib/org-scope";
import { clientDocumentFilter, transmissionTargets } from "@/lib/client-document-access";
import { scanFileName } from "@/lib/scan-file-name";

// Espace client (2026-08-24): mirrors contraventions/actions.ts's toggleVisibleClientAction —
// admin-only, never automatic. A société never sees a courrier unless an admin explicitly
// flips this on for that exact document.
export async function toggleCourrierVisibleClientAction(id: string, next: boolean) {
  const isAdmin = await isAdminSession();
  if (!isAdmin) notFound();

  const doc=await prisma.courrier.findFirst({where:{id,...await getVisibleSocieteFilter()},select:{updatedAt:true,societe:true,societesDestinataires:true,data:true}})
  if(!doc||next&&!(await import("@/lib/fine-delivery-status")).deliveryStatus(doc).sent)notFound()
  const result=await prisma.courrier.updateMany({where:{id,societe:doc.societe,updatedAt:doc.updatedAt},data:{visibleClient:next}});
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
  status: "envoye" | "echec" | "regroupe" | "couvert";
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

function revalidateForTransmission(id: string) {
  revalidatePath("/courriers");
  revalidatePath("/admin/scans");
  revalidatePath("/client");
  revalidatePath("/client/courriers");
  revalidatePath(`/courriers/${id}`);
}

/** The portal change and its optional notification must commit together. */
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
    select: { updatedAt: true, data: true, societe: true, visibleClient: true, fileName: true, fileMime: true, type: true },
  });
  if (!courrier) notFound();

  const existingData = (courrier.data as Record<string, unknown>) ?? {};
  if (existingData.invoiceReview) throw new Error("Vérifiez la facture dans Documents reçus avant de la transmettre.");
  const existingTransmission = existingData.transmissionClient as TransmissionClientInfo | undefined;
  const alreadySameTarget = JSON.stringify([...(existingTransmission?.societes ?? [existingTransmission?.societe])].sort()) === JSON.stringify([...targets].sort()) && courrier.visibleClient;
  const original = opts.completeReview && courrier.societe !== targets[0] ? await prisma.emailScan.findFirst({
    where: { courrierId }, orderBy: { createdAt: "asc" }, select: { id: true, receivedAt: true },
  }) : null;
  const fileName = original ? scanFileName({ ...original, societe: targets[0], fileMime: courrier.fileMime }, courrier.type) : courrier.fileName;
  const titre = opts.titre ?? existingTransmission?.titre ?? fileName;

  const plan = await planNotification(opts, targets);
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
    notifications: alreadySameTarget ? existingTransmission?.notifications : [],
  };

  const queued = await prisma.$transaction(async tx => {
    const result = await tx.courrier.updateMany({
      where: { id: courrierId, societe: courrier.societe, updatedAt: courrier.updatedAt },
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
    if (result.count !== 1) throw Error("Le courrier a changé. Actualisez la fiche.");
    return plan?.(tx, courrierNotice(courrierId, opts.type || courrier.type, existingData));
  });
  const notificationWarning = await finishNotification(queued);

  revalidateForTransmission(courrierId);
  if (opts.completeReview) revalidatePath("/courriers/traitement");
  return { notificationWarning };
}

export async function resendFailedCourrierNotificationsAction(courrierId: string) {
  if (!(await isAdminSession())) notFound();
  const warning = await retryNotification("courrier", courrierId);
  revalidateForTransmission(courrierId);
  return warning;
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

  revalidateForTransmission(courrierId);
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

