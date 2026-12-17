import { prisma } from "@/lib/prisma";
import { requireSociete } from "@/lib/auth";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState } from "@/components/ui/EmptyState";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { DocumentViewerTrigger } from "@/components/DocumentViewerTrigger";
import { getClientEnvoiData, COURRIER_LIST_SELECT } from "@/lib/courriers";
import { fmtDateTime } from "@/lib/utils";
import { Download, Eye, Send } from "lucide-react";
import { EnvoyerDocumentButton } from "./EnvoyerDocumentModal";

export const dynamic = "force-dynamic";

function statutTone(statut: string | undefined): BadgeTone {
  if (statut === "Traité") return "success";
  if (statut === "Vu") return "info";
  return "warning"; // Nouveau
}

export default async function DocumentsEnvoyesPage() {
  const societe = await requireSociete();

  const items = await prisma.courrier.findMany({
    where: { societe, source: "CLIENT" },
    orderBy: { receivedAt: "desc" },
    select: COURRIER_LIST_SELECT,
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Documents envoyés"
        description="Les documents que vous avez transmis à notre équipe, et leur statut de traitement."
        actions={<EnvoyerDocumentButton />}
      />

      {items.length === 0 ? (
        <EmptyState
          icon={Send}
          title="Aucun document envoyé pour le moment"
          description="Utilisez « Envoyer un document » pour transmettre un fichier à notre équipe."
        />
      ) : (
        <div className="table-shell">
          <table className="ca-records w-full text-sm">
            <thead className="table-head">
              <tr>
                <th className="p-3 text-left">Titre / objet</th>
                <th className="p-3 text-left">Type</th>
                <th className="p-3 text-left">Dossier associé</th>
                <th className="p-3 text-left">Envoyé le</th>
                <th className="p-3 text-left">Statut</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => {
                const d = getClientEnvoiData(item.data);
                return (
                  <tr key={item.id} className="border-t border-slate-100 hover:bg-slate-50">
                    <td data-label="Titre / objet" data-heading="" className="p-3 max-w-xs truncate font-medium text-slate-800" title={d.titre ?? ""}>{d.titre ?? item.fileName}</td>
                    <td data-label="Type" className="p-3">{d.typeDocument ?? "—"}</td>
                    <td data-label="Dossier associé" className="p-3 font-mono text-xs">{d.reference ?? "—"}</td>
                    <td data-label="Envoyé le" className="p-3">{fmtDateTime(item.receivedAt)}</td>
                    <td data-label="Statut" className="p-3"><StatusBadge status={d.statut ?? "Nouveau"} /></td>
                    <td data-label="Actions" data-actions="" className="p-3 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <DocumentViewerTrigger
                          fileUrl={`/api/client/courriers/${item.id}/document`}
                          downloadUrl={`/api/client/courriers/${item.id}/document?download=1`}
                          fileName={item.fileName}
                          fileMime={item.fileMime}
                          title="Visualiser"
                          className="inline-flex items-center gap-1.5 rounded-md p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
                        >
                          <Eye size={15} />
                        </DocumentViewerTrigger>

                        <a
                          href={`/api/client/courriers/${item.id}/document?download=1`}
                          download={item.fileName}
                          title="Télécharger"
                          className="inline-flex items-center gap-1.5 rounded-md p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
                        >
                          <Download size={15} />
                        </a>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
