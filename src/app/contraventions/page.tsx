import { fineDeliveryStatus } from "@/lib/fine-delivery-status";
import { FineListCard } from "@/components/FineListCard";
import { prisma } from "@/lib/prisma";
import Link from "next/link";
import { Plus, ScanLine, ExternalLink, FileWarning } from "lucide-react";
import { requireSociete, isAdminSession } from "@/lib/auth";
import { getVisibleSocieteFilter } from "@/lib/org-scope";
import { EmptyState } from "@/components/ui/EmptyState";
import { toggleVisibleClientAction } from "./actions";
import { HelpHint } from "@/components/ui/HelpHint";

export const dynamic = "force-dynamic";

export default async function ContraventionsListPage({
  searchParams,
}: {
  searchParams?: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const societe = await requireSociete();
  const isAdmin = await isAdminSession();
  const resolvedSearchParams = searchParams ? await searchParams : {};
  const rawView = Array.isArray(resolvedSearchParams.view)
    ? resolvedSearchParams.view[0]
    : resolvedSearchParams.view;
  
  const view = rawView === "a_envoyer" || rawView === "envoyees" || rawView === "a_denoncer" || rawView === "paiement_attente" || rawView === "en_retard" || rawView === "terminees"
    ? rawView
    : "toutes";

  // Filtre additionnel, composable avec `view` — utilisé par la carte "Dossiers prêts à envoyer"
  // du tableau de bord (dossiers complets, jamais encore transmis au client).
  const rawTransmis = Array.isArray(resolvedSearchParams.transmis) ? resolvedSearchParams.transmis[0] : resolvedSearchParams.transmis;
  const transmisFilter = rawTransmis === "non" ? "non" : null;

  const items = await prisma.contravention.findMany({
    where: await getVisibleSocieteFilter(),
    include: { vehicule: true, conducteur: true },
    orderBy: { createdAt: "desc" },
  });

  const filteredItems = items.filter((item) => {
    if (transmisFilter === "non" && fineDeliveryStatus(item).sent) return false;
    if (view === "a_envoyer") return !fineDeliveryStatus(item).sent;
    if (view === "envoyees") return fineDeliveryStatus(item).sent;
    if (view === "a_denoncer") {
      return item.statutDenonciation !== "Effectuée" && item.statutDenonciation !== "Non applicable";
    }
    if (view === "paiement_attente") {
      return item.statutPaiement === "En attente";
    }
    if (view === "en_retard") {
      return item.statutPaiement !== "Payé" && item.dateLimitePaiement && 
             new Date(item.dateLimitePaiement.split("/").reverse().join("-")) < new Date();
    }
    if (view === "terminees") {
      return item.statutPaiement === "Payé" && item.statutDenonciation === "Effectuée";
    }
    return true;
  });

  const counts = {
    toutes: items.length,
    a_envoyer: items.filter(item => !fineDeliveryStatus(item).sent).length,
    envoyees: items.filter(item => fineDeliveryStatus(item).sent).length,
    a_denoncer: items.filter((item) => item.statutDenonciation !== "Effectuée" && item.statutDenonciation !== "Non applicable").length,
    paiement_attente: items.filter((item) => item.statutPaiement === "En attente").length,
    en_retard: items.filter((item) => item.statutPaiement !== "Payé" && item.dateLimitePaiement && 
             new Date(item.dateLimitePaiement.split("/").reverse().join("-")) < new Date()).length,
    terminees: items.filter((item) => item.statutPaiement === "Payé" && item.statutDenonciation === "Effectuée").length,
  };

  return (
    <div className="min-w-0 space-y-4">
      <header className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-brand-600">Suivi</p>
          <h1 className="mt-2 flex items-center gap-2 text-2xl font-semibold tracking-[-0.03em] text-slate-900">
            Contraventions
            <HelpHint
              text="Chaque dossier suit deux statuts indépendants : la Dénonciation (à l'ANTAI) et le Paiement. Utilisez le bouton Visible/Masquée pour décider si la société cliente voit ce dossier."
              guideHref="/aide/gerer-les-contraventions"
            />
          </h1>
          <p className="mt-1 text-sm text-slate-500">{filteredItems.length} dossier(s) affiché(s)</p>
          {transmisFilter === "non" && (
            <p className="mt-1.5 flex items-center gap-2 text-xs font-medium text-brand-700">
              <span className="rounded-full bg-brand-50 px-2 py-0.5 ring-1 ring-inset ring-brand-500/15">Filtre actif : non transmis au client</span>
              <Link href={`/contraventions?view=${view}`} className="text-slate-400 hover:text-slate-600 hover:underline">Retirer ✕</Link>
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && <Link href="/contraventions/traitement" title="Traiter en série / Envoi groupé" className="btn-primary min-h-11 text-xs">Traitement par lot</Link>}
          <Link href="/contraventions/new" className="btn-secondary min-h-11 text-xs"><Plus size={14} /> Saisir</Link>
          <details className="relative"><summary className="btn-secondary min-h-11 list-none text-xs [&::-webkit-details-marker]:hidden">Autres ···</summary><div className="absolute right-0 z-30 mt-2 w-48 rounded-xl border bg-white p-2 shadow-lg"><Link href="/contraventions/scan" className="flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm hover:bg-slate-50"><ScanLine size={15} /> Scanner</Link><a href="https://www.antai.gouv.fr" target="_blank" rel="noopener noreferrer" className="flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm hover:bg-slate-50"><ExternalLink size={15} /> Site ANTAI</a></div></details>
        </div>
      </header>

      <div className="space-y-1.5">
        <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-slate-100 p-1" aria-label="Suivi des transmissions">
          <FilterLink href="/contraventions?view=toutes" label="Toutes" count={counts.toutes} active={view === "toutes"} />
          <FilterLink href="/contraventions?view=a_envoyer" label="À envoyer" count={counts.a_envoyer} active={view === "a_envoyer"} />
          <FilterLink href="/contraventions?view=envoyees" label="Déjà envoyées" count={counts.envoyees} active={view === "envoyees"} />
        </div>
        <details open={["a_denoncer", "paiement_attente", "en_retard", "terminees"].includes(view)} className="group">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between rounded-lg px-1 text-xs font-medium text-slate-500 [&::-webkit-details-marker]:hidden">Autres filtres <span>{counts.en_retard > 0 ? `${counts.en_retard} en retard · ` : ""}<span aria-hidden="true">⌄</span></span></summary>
          <div className="flex flex-wrap gap-2 pb-2">
            <FilterLink href="/contraventions?view=a_denoncer" label="À dénoncer" count={counts.a_denoncer} active={view === "a_denoncer"} />
            <FilterLink href="/contraventions?view=paiement_attente" label="Paiement en attente" count={counts.paiement_attente} active={view === "paiement_attente"} />
            <FilterLink href="/contraventions?view=en_retard" label="En retard" count={counts.en_retard} active={view === "en_retard"} />
            <FilterLink href="/contraventions?view=terminees" label="Terminées" count={counts.terminees} active={view === "terminees"} />
          </div>
        </details>
      </div>

      {filteredItems.length === 0 ? <EmptyState icon={FileWarning} title="Aucune contravention pour cette vue" description="Scannez un avis de contravention ou ajustez les filtres ci-dessus." action={{ label: "Scanner un document", href: "/contraventions/scan" }} /> : (
        <div className="grid min-w-0 gap-3 xl:grid-cols-2" aria-label="Liste des contraventions">
          {filteredItems.map(c => <FineListCard key={c.id} fine={c} href={`/contraventions/${c.id}?from=${view}`} actions={isAdmin ? <form action={toggleVisibleClientAction.bind(null, c.id, !c.visibleClient)} className="min-w-0">
            <button type="submit" aria-label={`${c.visibleClient ? "Masquer" : "Afficher"} le dossier ${c.numDossier} ${c.visibleClient ? "au" : "pour le"} client`} className={`btn-secondary min-h-11 w-full whitespace-normal text-center ${c.visibleClient ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "text-slate-600"}`}>
              <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${c.visibleClient ? "bg-emerald-500" : "bg-slate-400"}`} />{c.visibleClient ? "Visible au client" : "Masqué au client"}
            </button>
          </form> : undefined} />)}
        </div>
      )}
    </div>
  );
}

function FilterLink({ href, label, count, active }: { href: string; label: string; count: number; active: boolean }) {
  return (
    <Link href={href} aria-current={active ? "page" : undefined} className={`inline-flex min-h-11 max-w-full items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-center text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 ${active ? "border-brand-600 bg-brand-600 text-white shadow-sm" : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"}`}>
      {label} <span className={active ? "text-white/80" : "text-slate-500"}>({count})</span>
    </Link>
  );
}
