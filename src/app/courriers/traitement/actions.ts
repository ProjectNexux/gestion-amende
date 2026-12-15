"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isAdminSession } from "@/lib/auth";
import { getVisibleSocieteFilter } from "@/lib/org-scope";
import { prisma } from "@/lib/prisma";
import { fineDeliveryStatus } from "@/lib/fine-delivery-status";
import { reviewHref } from "@/lib/document-inbox";
import { transmitCourrierToClientAction } from "../actions";
import { transmitContraventionToClientAction } from "@/app/contraventions/actions";

type ReviewState = { error?: string };

export async function transmitReviewedDocument(kind: "courrier" | "pv", id: string, _state: ReviewState, form: FormData): Promise<ReviewState> {
  if (!(await isAdminSession())) return { error: "Accès réservé à l’administration." };
  const value = (key: string) => String(form.get(key) ?? "").trim() || null;
  const societe = value("destinataire");
  if (!societe) return { error: "Choisissez la société destinataire." };
  const scope = await getVisibleSocieteFilter();
  const [recipient] = await prisma.societe.findMany({
    where: { AND: [{ nom: scope.societe }, { nom: societe }], isOrganizationHome: false, disabledAt: null, archivedAt: null },
    select: { id: true },
    take: 1,
  });
  if (!recipient) return { error: "La société sélectionnée n’est plus disponible." };

  try {
    if (kind === "pv") {
      const fine = await prisma.contravention.findFirst({
        where: { id, ...scope },
        select: { id: true, transmissionClient: true, societesDestinataires: true },
      });
      if (!fine) return { error: "Avis introuvable." };
      if (!fineDeliveryStatus(fine).sent) {
        const montant = value("montantAmende");
        const amount = montant === null ? null : Number(montant.replace(",", "."));
        if (amount !== null && (!Number.isFinite(amount) || amount < 0)) return { error: "Le montant de l’amende est invalide." };
        await prisma.contravention.updateMany({
          where: { id, ...scope },
          data: {
            numAvis: value("numAvis"),
            natureInfraction: value("natureInfraction"),
            dateInfraction: value("dateInfraction"),
            heureInfraction: value("heureInfraction"),
            lieuInfraction: value("lieuInfraction"),
            montantAmende: amount,
          },
        });
        const result = await transmitContraventionToClientAction(id, societe, { onlyIfUnsent: true });
        if (!result.success) return { error: result.error + " Les informations saisies ont été enregistrées." };
      }
    } else {
      await transmitCourrierToClientAction(id, societe, { completeReview: true, titre: value("titre") ?? undefined });
    }
  } catch {
    return { error: "La transmission n’a pas pu être confirmée. Réessayez depuis ce courrier." };
  }
  revalidatePath("/courriers");
  revalidatePath("/courriers/traitement");
  redirect(reviewHref(kind, id));
}
