import { FineListCard } from "@/components/FineListCard";
import { clientDocumentFilter } from "@/lib/client-document-access";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireSociete } from "@/lib/auth";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState } from "@/components/ui/EmptyState";
import { ExternalLink, FileWarning } from "lucide-react";

export const dynamic = "force-dynamic";

const VIEWS = ["toutes", "a_denoncer", "paiement_attente", "en_retard", "terminees"] as const;
type View = (typeof VIEWS)[number];

export default async function ClientContraventionsPage({
  searchParams,
}: {
  searchParams?: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const societe = await requireSociete();
  const resolved = searchParams ? await searchParams : {};
  // Compat: l'ancien lien `?filtre=a_traiter` (encore utilisé par le tableau de bord) équivaut à
  // "paiement_attente" dans la nouvelle nomenclature à 5 filtres.
  const rawFiltreLegacy = Array.isArray(resolved.filtre) ? resolved.filtre[0] : resolved.filtre;
  const rawView = Array.isArray(resolved.view) ? resolved.view[0] : resolved.view;
  const view: View = (VIEWS as readonly string[]).includes(rawView ?? "")
    ? (rawView as View)
    : rawFiltreLegacy === "a_traiter"
      ? "paiement_attente"
      : "toutes";

  // Strict double filter: société AND visibleClient — jamais un dossier non transmis explicitement.
  const items = await prisma.contravention.findMany({
    where: { ...clientDocumentFilter(societe) },
    include: { vehicule: true, conducteur: true },
    orderBy: { createdAt: "desc" },
  });

  const isEnRetard = (item: (typeof items)[number]) =>
    item.statutPaiement !== "Payé" &&
    !!item.dateLimitePaiement &&
    new Date(item.dateLimitePaiement.split("/").reverse().join("-")) < new Date();

  const filtered = items.filter((item) => {
    if (view === "a_denoncer") return item.statutDenonciation !== "Effectuée" && item.statutDenonciation !== "Non applicable";
    if (view === "paiement_attente") return item.statutPaiement === "En attente";
    if (view === "en_retard") return isEnRetard(item);
    if (view === "terminees") return item.statutPaiement === "Payé" && item.statutDenonciation === "Effectuée";
    return true;
  });

  const counts: Record<View, number> = {
    toutes: items.length,
    a_denoncer: items.filter((i) => i.statutDenonciation !== "Effectuée" && i.statutDenonciation !== "Non applicable").length,
    paiement_attente: items.filter((i) => i.statutPaiement === "En attente").length,
    en_retard: items.filter(isEnRetard).length,
    terminees: items.filter((i) => i.statutPaiement === "Payé" && i.statutDenonciation === "Effectuée").length,
  };

  const labels: Record<View, string> = {
    toutes: "Toutes",
    a_denoncer: "À dénoncer",
    paiement_attente: "Paiement en attente",
    en_retard: "En retard",
    terminees: "Terminées",
  };

  return (
    <div className="min-w-0 space-y-5">
      <PageHeader
        title="Mes contraventions"
        description={`${filtered.length} dossier(s) affiché(s)`}
        actions={
          <><Link href="/client/conducteurs" className="btn-secondary min-h-11 text-sm">Mes conducteurs</Link>
          <a href="https://www.antai.gouv.fr" target="_blank" rel="noopener noreferrer" className="btn-secondary min-h-11 text-sm">
            <ExternalLink size={15} /> Site officiel ANTAI
          </a></>
        }
      />

      <div className="flex flex-wrap gap-2">
        {VIEWS.map((v) => (
          <Link
            key={v}
            href={`/client/contraventions?view=${v}`}
            aria-current={view === v ? "page" : undefined}
            className={`inline-flex min-h-11 max-w-full items-center justify-center gap-1 rounded-xl border px-3 py-2 text-center text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 focus-visible:ring-offset-2 ${
              view === v
                ? "border-teal-600 bg-teal-600 text-white shadow-sm"
                : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
            }`}
          >
            {labels[v]} <span className={view === v ? "text-white/80" : "text-slate-500"}>({counts[v]})</span>
          </Link>
        ))}
      </div>

      {filtered.length === 0 ? (
        <EmptyState icon={FileWarning} title="Aucun dossier dans cette vue" description="Les dossiers transmis par notre équipe apparaîtront ici." />
      ) : (
        <div className="grid min-w-0 gap-4 xl:grid-cols-2" aria-label="Mes dossiers de contravention">
          {filtered.map(item => <FineListCard key={item.id} fine={item} href={`/client/contraventions/${item.id}`} client />)}
        </div>
      )}
    </div>
  );
}
