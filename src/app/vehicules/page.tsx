import { prisma } from "@/lib/prisma";
import { createVehicule, deleteVehicule } from "./actions";
import { requireSociete, isAdminSession } from "@/lib/auth";
import { getVisibleSocieteFilter, getVisibleSocieteNames, isSocieteVisible } from "@/lib/org-scope";
import AddVehiculePanel from "./AddVehiculePanel";
import ImportVehiculesPanel from "./ImportVehiculesPanel";
import SocieteFilterForm from "./SocieteFilterForm";
import Link from "next/link";
import { Download } from "lucide-react";
import { Car } from "lucide-react";
import { EmptyState } from "@/components/ui/EmptyState";

export const dynamic = "force-dynamic";

type PageProps = {
  searchParams: Promise<{ societe?: string }>;
};

export default async function VehiculesPage({ searchParams }: PageProps) {
  const societe = await requireSociete();
  const isAdmin = await isAdminSession();
  const { societe: societeFilter } = await searchParams;
  const requestedFilter = isAdmin ? societeFilter?.trim() || null : null;
  const effectiveFilter = requestedFilter && (await isSocieteVisible(requestedFilter)) ? requestedFilter : null;

  const items = await prisma.vehicule.findMany({
    where: effectiveFilter ? { societe: effectiveFilter } : await getVisibleSocieteFilter(),
    orderBy: { code: "asc" },
  });
  const names = await getVisibleSocieteNames();
  const allSocietes = isAdmin
    ? await prisma.societe.findMany({ where: names === "all-own-societe" ? {} : { nom: { in: names } }, select: { nom: true }, orderBy: { nom: "asc" } })
    : [];

  const exportHref = effectiveFilter ? `/api/vehicules/export?societe=${encodeURIComponent(effectiveFilter)}` : "/api/vehicules/export";

  return (
    <div className="space-y-6">
      <AddVehiculePanel
        action={createVehicule}
        extraActions={
          <>
            <ImportVehiculesPanel />
            <a href={exportHref} className="btn-secondary inline-flex items-center gap-2">
              <Download size={16} /> Exporter Excel
            </a>
          </>
        }
      />

      {isAdmin && allSocietes.length > 0 && (
        <SocieteFilterForm societes={allSocietes.map((s) => s.nom)} current={effectiveFilter} />
      )}

      <div className="table-shell">
        <table className="ca-records w-full text-sm">
          <thead className="table-head">
            <tr>
              <th className="p-3 text-left">Société</th>
              <th className="p-3 text-left">Code</th>
              <th className="p-3 text-left">Immat.</th>
              <th className="p-3 text-left">Marque / Modèle</th>
              <th className="p-3 text-left">Type</th>
              <th className="p-3 text-left">Service</th>
              <th className="p-3 text-left">Statut</th>
              <th className="p-3 text-left">Actions</th>
            </tr>
          </thead>
          <tbody>
            {items.length === 0 && (
              <tr>
                <td colSpan={8}>
                  <EmptyState
                    icon={Car}
                    title="Aucun véhicule enregistré"
                    description="Ajoutez votre premier véhicule pour commencer à suivre ses contraventions."
                  />
                </td>
              </tr>
            )}
            {items.map((v) => (
              <tr key={v.id} className="table-row">
                <td data-label="Société" className="p-3 text-slate-700">{v.societe}</td>
                <td data-label="Code" className="p-3 font-mono text-xs text-slate-600">{v.code}</td>
                <td data-label="Immat." data-heading="" className="p-3 font-medium text-slate-900">{v.immatriculation}</td>
                <td data-label="Marque / Modèle" className="p-3 text-slate-600">{v.marque} {v.modele}</td>
                <td data-label="Type" className="p-3 text-slate-600">{v.typeVehicule ?? "—"}</td>
                <td data-label="Service" className="p-3 text-slate-600">{v.service ?? "—"}</td>
                <td data-label="Statut" className="p-3 text-slate-600">{v.statut}</td>
                <td data-label="Actions" data-actions="" className="p-3 text-right">
                  <div className="flex items-center justify-end gap-3">
                    <Link href={`/vehicules/${v.id}`} className="text-xs font-medium text-brand-700 hover:underline">Voir / Modifier</Link>
                    <form action={deleteVehicule.bind(null, v.id)}>
                      <button className="text-xs font-medium text-rose-700 hover:underline">Suppr.</button>
                    </form>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
