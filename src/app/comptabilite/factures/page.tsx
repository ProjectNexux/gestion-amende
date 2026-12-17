import { TransmettreClientButton } from "@/components/TransmettreClientModal";
import type { TransmissionClientInfo } from "@/app/courriers/actions";
import { prisma } from "@/lib/prisma";
import Link from "next/link";
import { Eye, Plus, Receipt } from "lucide-react";
import { requireSociete, isAdminSession } from "@/lib/auth";
import { getVisibleSocieteFilter } from "@/lib/org-scope";
import { DocumentViewerTrigger } from "@/components/DocumentViewerTrigger";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { invoiceDisplay, invoiceReviewHref, forwardStatutTone, origineLabel } from "@/lib/comptabilite";
import { COURRIER_LIST_SELECT } from "@/lib/courriers";
import { fmtMoney, fmtDateTime } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function FacturesPage() {
  const societe = await requireSociete();
  const isAdmin = await isAdminSession();

  const items = await prisma.courrier.findMany({
    where: { type: "facture", ...(await getVisibleSocieteFilter()) },
    orderBy: { receivedAt: "desc" },
    select: COURRIER_LIST_SELECT,
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Factures</h1>
          <p className="text-sm text-slate-500">{items.length} facture{items.length === 1 ? "" : "s"} · Les données des factures en attente de contrôle restent provisoires.</p>
        </div>
        <Link
          href="/comptabilite/factures/new"
          className="inline-flex items-center gap-2 rounded-lg bg-[var(--color-brand)] px-4 py-2 text-sm font-medium text-white shadow-sm transition hover:bg-[var(--color-brand-dark)]"
        >
          <Plus size={15} /> Ajouter une facture
        </Link>
      </div>

      <div className="table-shell">
        <table className="ca-records w-full text-sm">
          <thead className="table-head">
            <tr>
              <th className="p-3 text-left">Date</th>
              <th className="p-3 text-left">Société</th>
              <th className="p-3 text-left">Fournisseur</th>
              <th className="p-3 text-left">N° facture</th>
              <th className="p-3 text-right">Montant</th>
              <th className="p-3 text-left">Échéance</th>
              <th className="p-3 text-left">Origine</th>
              <th className="p-3 text-left">Transmission</th>
              <th className="p-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => {
              const d = invoiceDisplay(item.data, isAdmin);
              const review = d.invoiceReview;
              return (
                <tr key={item.id} className="border-t border-slate-100 hover:bg-slate-50">
                  <td data-label="Date" className="p-3">{d.dateDocument ?? fmtDateTime(item.receivedAt)}</td>
                  <td data-label="Société" data-heading="" className="p-3">{review?.unassigned ? "À identifier" : item.societe}</td>
                  <td data-label="Fournisseur" className="p-3">
                    <Link href={`/comptabilite/factures/${item.id}`} className="font-medium text-slate-800 hover:underline">
                      {d.emetteur ?? "Non détecté"}
                    </Link>
                  </td>
                  <td data-label="N° facture" className="p-3 font-mono text-xs">{d.reference ?? "—"}</td>
                  <td data-label="Montant" className="p-3 text-right">{d.montant != null ? fmtMoney(d.montant) : "—"}</td>
                  <td data-label="Échéance" className="p-3">{d.echeance ?? "—"}</td>
                  <td data-label="Origine" className="p-3"><Badge tone={d.origine === "manuel" ? "info" : "neutral"}>{origineLabel(d.origine)}</Badge></td>
                  <td data-label="Transmission" className="p-3"><Badge tone={forwardStatutTone(d.forward?.statut)}>{d.forward?.statut ?? "Non transmis"}</Badge></td>
                  <td data-label="Actions" data-actions="" className="p-3 text-right">
                    <div className="flex items-center justify-end gap-2">
                    {review ? (
                      <Link href={invoiceReviewHref(review)} title="Ouvrir le contrôle dans la file À traiter" className="whitespace-nowrap hover:underline">
                        <Badge tone={review.conflict ? "danger" : "warning"}>{review.conflict ? "Bloquée" : "À vérifier"}</Badge>
                      </Link>
                    ) : isAdmin && <TransmettreClientButton id={item.id} fileName={item.fileName} fileMime={item.fileMime} currentType={item.type} detectedSociete={item.societe} visibleClient={item.visibleClient} societesDestinataires={item.societesDestinataires} transmission={(item.data as Record<string, unknown> | null)?.transmissionClient as TransmissionClientInfo | undefined ?? null} compact />}
                    <DocumentViewerTrigger
                      fileUrl={`/api/courriers/${item.id}`}
                      downloadUrl={`/api/courriers/${item.id}?download=1`}
                      fileName={item.fileName}
                      fileMime={item.fileMime}
                      title="Visualiser"
                      className="grid h-7 w-7 place-items-center rounded-md text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
                    >
                      <Eye size={15} />
                    </DocumentViewerTrigger>
                    </div>
                  </td>
                </tr>
              );
            })}
            {items.length === 0 && (
              <tr>
                <td colSpan={9}>
                  <EmptyState
                    icon={Receipt}
                    title="Aucune facture pour le moment"
                    description="Les factures détectées automatiquement ou ajoutées manuellement apparaîtront ici."
                    action={{ label: "Ajouter une facture", href: "/comptabilite/factures/new" }}
                  />
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

