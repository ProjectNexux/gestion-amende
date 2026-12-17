import { TransmettreClientButton } from "@/components/TransmettreClientModal";
import type { TransmissionClientInfo } from "@/app/courriers/actions";
import { prisma } from "@/lib/prisma";
import Link from "next/link";
import { requireSociete, isAdminSession } from "@/lib/auth";
import { getVisibleSocieteFilter } from "@/lib/org-scope";
import { createRetardPaiementManuelle } from "./actions";
import AddRetardPaiementPanel from "./AddRetardPaiementPanel";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { EmptyState } from "@/components/ui/EmptyState";
import { ClockAlert } from "lucide-react";
import { getRetardPaiementData, resteAPayer, COURRIER_LIST_SELECT } from "@/lib/courriers";
import { fmtMoneyCents } from "@/lib/utils";

export const dynamic = "force-dynamic";

function statutTone(statut: string | undefined): BadgeTone {
  if (statut === "Payé") return "success";
  if (statut === "Échec de paiement") return "danger";
  if (statut === "Remboursé") return "neutral";
  if (statut === "Partiellement payé" || statut === "Paiement en attente") return "warning";
  return "neutral"; // Non payé
}

export default async function RetardsPaiementPage() {
  const societe = await requireSociete();
  const isAdmin = await isAdminSession();

  const items = await prisma.courrier.findMany({
    where: { type: "retard_paiement", ...(await getVisibleSocieteFilter()) },
    orderBy: { receivedAt: "desc" },
    select: COURRIER_LIST_SELECT,
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Retards de paiement</h1>
        <p className="text-sm text-slate-500">{items.length} dossier(s)</p>
      </div>

      <AddRetardPaiementPanel action={createRetardPaiementManuelle} />

      <div className="table-shell">
        <table className="ca-records w-full text-sm">
          <thead className="table-head">
            <tr>
              <th className="p-3 text-left">Bénéficiaire</th>
              <th className="p-3 text-left">Débiteur</th>
              <th className="p-3 text-left">Référence</th>
              <th className="p-3 text-left">Échéance</th>
              <th className="p-3 text-right">Montant dû</th>
              <th className="p-3 text-right">Reste à payer</th>
              <th className="p-3 text-left">Statut</th>
              <th className="p-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => {
              const d = getRetardPaiementData(item.data);
              return (
                <tr key={item.id} className="border-t border-slate-100 hover:bg-slate-50">
                  <td data-label="Bénéficiaire" data-heading="" className="p-3">
                    <Link href={`/courriers/retards-paiement/${item.id}`} className="font-medium text-slate-800 hover:underline">
                      {d.beneficiaire ?? "—"}
                    </Link>
                  </td>
                  <td data-label="Débiteur" className="p-3">{d.debiteur ?? "—"}</td>
                  <td data-label="Référence" className="p-3 font-mono text-xs">{d.reference ?? "—"}</td>
                  <td data-label="Échéance" className="p-3">{d.dateEcheance ?? "—"}</td>
                  <td data-label="Montant dû" className="p-3 text-right">{fmtMoneyCents(d.montantDu)}</td>
                  <td data-label="Reste à payer" className="p-3 text-right font-medium">{fmtMoneyCents(resteAPayer(d))}</td>
                  <td data-label="Statut" className="p-3"><StatusBadge status={d.statutPaiement ?? "Non payé"} /></td>
                  <td data-label="Actions" data-actions="" className="p-3">{isAdmin && <TransmettreClientButton id={item.id} fileName={item.fileName} fileMime={item.fileMime} currentType={item.type} detectedSociete={item.societe} visibleClient={item.visibleClient} societesDestinataires={item.societesDestinataires} transmission={(item.data as Record<string, unknown> | null)?.transmissionClient as TransmissionClientInfo | undefined ?? null} compact />}</td>
                </tr>
              );
            })}
            {items.length === 0 && (
              <tr>
                <td colSpan={8}>
                  <EmptyState icon={ClockAlert} title="Aucun retard de paiement" description="Les relances et retards de paiement détectés ou ajoutés manuellement apparaîtront ici." />
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
