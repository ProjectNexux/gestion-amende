import { DeliveryBadges } from "@/components/DeliveryBadges";
import Link from "next/link";
import { ArrowDownToLine, ArrowRight, Eye, Inbox, SlidersHorizontal } from "lucide-react";
import { requireSociete, isAdminSession } from "@/lib/auth";
import { getVisibleSocieteFilter } from "@/lib/org-scope";
import { categoryLabel, getDocumentInbox, scanReviewCounts, reviewHref } from "@/lib/document-inbox";
import { COURRIER_TREATMENT_FILTERS, courrierTreatmentLabel } from "@/lib/courrier-treatment";
import { courrierSourceLabel } from "@/lib/courriers";
import { fmtDateTime } from "@/lib/utils";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { DocumentViewerTrigger } from "@/components/DocumentViewerTrigger";
import { InboxRefresh } from "./InboxRefresh";

const PAGE_SIZE = 30;
const UNKNOWN_COMPANY = "__a_identifier__";
const first = (value: string | string[] | undefined) => Array.isArray(value) ? value[0] : value;

export default async function CourriersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireSociete();
  const [params, isAdmin, scope] = await Promise.all([searchParams, isAdminSession(), getVisibleSocieteFilter()]);
  const [{ rows, companies }, { count: incoming, active }] = await Promise.all([
    getDocumentInbox(scope),
    isAdmin ? scanReviewCounts(scope) : { count: 0, active: false },
  ]);
  const filter = COURRIER_TREATMENT_FILTERS.find(option => option.value === first(params.traitement))?.value ?? "tous";
  const requestedCompany = first(params.societe);
  const company = requestedCompany === UNKNOWN_COMPANY || companies.some(item => item.nom === requestedCompany) ? requestedCompany : undefined;
  const categories = [...new Set(rows.map(row => row.category))].sort((a, b) => categoryLabel(a).localeCompare(categoryLabel(b), "fr"));
  const category = first(params.categorie);
  const categoryRows = category ? rows.filter(row => row.category === category) : rows;
  const transmission = first(params.transmission);
  const portail = first(params.portail);
  const deliveryRows = categoryRows.filter(({ delivery }) =>
    (transmission === "oui" ? delivery.sent : transmission === "non" ? !delivery.sent : true) &&
    (portail === "visible" ? delivery.visible : portail === "masque" ? !delivery.visible : true));
  const companyRows = deliveryRows.filter(row => !company || (company === UNKNOWN_COMPANY ? row.needsCompany : row.societe === company));
  const counts = { tous: companyRows.length, "non-traite": 0, partiel: 0, traite: 0 };
  for (const row of companyRows) counts[row.status]++;
  const filtered = filter === "tous" ? companyRows : companyRows.filter(row => row.status === filter);
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const requestedPage = Number.parseInt(first(params.page) ?? "1", 10);
  const page = Math.max(1, Math.min(pageCount, requestedPage || 1));
  const items = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  function href(nextFilter = filter, target = company, nextPage = 1) {
    const query = new URLSearchParams();
    if (nextFilter !== "tous") query.set("traitement", nextFilter);
    if (transmission) query.set("transmission", transmission);
    if (portail) query.set("portail", portail);
    if (category) query.set("categorie", category);
    if (target) query.set("societe", target);
    if (nextPage > 1) query.set("page", String(nextPage));
    return "/courriers" + (query.size ? "?" + query.toString() : "");
  }

  return (
    <div className="space-y-5">
      {isAdmin && <InboxRefresh active={active} />}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Tous les courriers</h1>
          <p className="mt-1 text-sm text-slate-500">{filtered.length} document{filtered.length === 1 ? "" : "s"}{filtered.length !== rows.length ? " sur " + rows.length : " dans votre espace"}. Saisies manuelles, courriers et contraventions avec scan, transmissions comprises.</p>
        </div>
        {isAdmin && <Link href="/courriers/traitement" className="btn-primary min-h-11 gap-2">Traiter les courriers <ArrowRight size={17} /></Link>}
      </header>
      {incoming > 0 && <Link href="/admin/scans?filter=to_review" className="flex items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm font-medium text-blue-800"><ArrowDownToLine size={17} /> {incoming} scan{incoming === 1 ? "" : "s"} à classer ou à vérifier <ArrowRight size={15} className="ml-auto" /></Link>}
      <div className="card flex flex-wrap items-center justify-between gap-3 p-3">
        <nav aria-label="Statut des courriers" className="flex flex-wrap gap-1">
          {COURRIER_TREATMENT_FILTERS.map(option => (
            <Link key={option.value} href={href(option.value)} aria-current={filter === option.value ? "page" : undefined}
              className={`inline-flex min-h-10 items-center gap-2 rounded-lg px-3 text-sm font-medium ${filter === option.value ? "bg-brand-50 text-brand-700" : "text-slate-600 hover:bg-slate-100"}`}>
              {option.label}<span className="text-xs tabular-nums opacity-75">{counts[option.value]}</span>
            </Link>
          ))}
        </nav>
        <form action="/courriers" className="flex min-w-0 flex-wrap items-center gap-2">
          {filter !== "tous" && <input type="hidden" name="traitement" value={filter} />}
          <SlidersHorizontal size={16} aria-hidden="true" className="shrink-0 text-slate-500" />
          <select key={category ?? ""} name="categorie" defaultValue={category ?? ""} className="field min-w-0 flex-1" aria-label="Filtrer par catégorie">
            <option value="">Toutes les catégories</option>
            {categories.map(key => <option key={key} value={key}>{categoryLabel(key)}</option>)}
          </select>
          <select key={"societe-" + company} name="societe" defaultValue={company ?? ""} className="field min-w-0 flex-1" aria-label="Filtrer par société">
            <option value="">Toutes les sociétés</option>
            <option value={UNKNOWN_COMPANY}>Société à identifier</option>
            {companies.map(item => <option key={item.nom}>{item.nom}</option>)}
          </select>
          <select name="transmission" key={"transmission-" + transmission} defaultValue={transmission ?? ""} className="field w-auto" aria-label="Transmission">
            <option value="">Toutes les transmissions</option>
            <option value="oui">Transmis</option>
            <option value="non">Non transmis</option>
          </select>
          <select name="portail" key={"portail-" + portail} defaultValue={portail ?? ""} className="field w-auto" aria-label="Visibilité du portail">
            <option value="">Toute visibilité</option>
            <option value="visible">Portail visible</option>
            <option value="masque">Portail masqué</option>
          </select>
          {(transmission || portail || category || company || filter !== "tous") && <Link href="/courriers" className="text-sm text-brand-700">Réinitialiser</Link>}
          <button type="submit" className="btn-secondary">Filtrer</button>
        </form>
      </div>
      <section className="card overflow-hidden" aria-label="Courriers reçus">
        {items.length > 0 ? (
          <ul className="divide-y divide-slate-100">
            {items.map(item => {
              const target = isAdmin ? reviewHref(item.kind, item.id) : item.detailHref;
              return (
                <li key={item.kind + item.id} className="grid gap-3 px-4 py-4 hover:bg-slate-50/60 sm:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)_auto] sm:items-center xl:px-5">
                  <div className="min-w-0">
                    <Link href={target} className="break-words text-sm font-semibold text-slate-900 hover:text-brand-700 hover:underline">{item.title}</Link>
                    <p className="mt-1 truncate text-xs text-slate-500" title={item.fileName}>{item.fileName}</p>
                    <p className="mt-1 text-xs text-slate-500">{courrierSourceLabel(item.source)} · {fmtDateTime(item.receivedAt)}</p>
                  </div>
                  <div className="min-w-0 text-sm">
                    {item.needsCompany ? <span className="font-medium text-amber-700">Société à identifier</span> : <Link href={href(filter, item.societe)} className="break-words font-medium text-brand-700 hover:underline">{item.societe}</Link>}
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      <Badge tone={item.status === "traite" ? "success" : item.status === "partiel" ? "warning" : "neutral"}>{courrierTreatmentLabel(item.status)}</Badge>
                      {isAdmin && <DeliveryBadges status={item.delivery} />}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 sm:justify-end">
                    <DocumentViewerTrigger fileUrl={item.fileUrl} downloadUrl={item.fileUrl + "?download=1"} fileName={item.fileName} fileMime={item.fileMime}
                      title="Visualiser" className="grid h-10 w-10 place-items-center rounded-lg text-slate-600 hover:bg-slate-100">
                      <Eye size={17} aria-hidden="true" />
                    </DocumentViewerTrigger>
                    <Link href={target} className="btn-secondary min-h-10 gap-1.5">{isAdmin && item.status !== "traite" ? "Traiter" : "Ouvrir"} <ArrowRight size={15} /></Link>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : <EmptyState icon={Inbox} title="Aucun courrier" description={rows.length ? "Aucun document ne correspond à ces filtres." : "Les documents apparaissent ici après leur classement."} />}
      </section>
      {pageCount > 1 && <nav aria-label="Pagination des courriers" className="flex flex-wrap items-center justify-end gap-3 text-sm text-slate-600">
        {page > 1 && <Link href={href(filter, company, page - 1)} className="btn-secondary">Précédente</Link>}
        <span>Page {page} sur {pageCount}</span>
        {page < pageCount && <Link href={href(filter, company, page + 1)} className="btn-secondary">Suivante</Link>}
      </nav>}
    </div>
  );
}
