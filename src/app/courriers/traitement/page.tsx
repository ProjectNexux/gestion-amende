import { ArrowLeft, ArrowRight, CheckCircle2 } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { isAdminSession, requireSociete } from "@/lib/auth";
import { getVisibleSocieteFilter } from "@/lib/org-scope";
import { getDocumentInbox, documentData, reviewHref } from "@/lib/document-inbox";
import { courrierTreatmentLabel } from "@/lib/courrier-treatment";
import { DOCUMENT_FIELD_LABELS } from "@/lib/document-labels-shared";
import { prisma } from "@/lib/prisma";
import { Badge } from "@/components/ui/Badge";
import { InlineDocument } from "@/components/InlineDocument";
import { ReviewForm } from "./ReviewForm";
import { recognizeScanSociete } from "@/lib/societe-detector";

const fieldLabels = DOCUMENT_FIELD_LABELS as Record<string, string>;

export default async function DocumentReviewPage({ searchParams }: { searchParams: Promise<{ id?: string; kind?: string }> }) {
  await requireSociete();
  if (!(await isAdminSession())) redirect("/courriers");
  const scope = await getVisibleSocieteFilter();
  const [{ id, kind }, { rows, companies }] = await Promise.all([searchParams, getDocumentInbox(scope)]);
  const pending = rows.filter(row => row.status !== "traite");
  if (!id && pending.length) redirect(reviewHref(pending[0].kind, pending[0].id));
  if (!id) return <div className="card space-y-3 p-6"><h1 className="text-xl font-semibold">Aucun courrier à traiter</h1><Link href="/courriers" className="btn-secondary">Retour à tous les courriers</Link></div>;
  const index = rows.findIndex(row => row.id === id && row.kind === kind);
  if (index < 0) notFound();
  const row = rows[index];
  const next = rows.slice(index + 1).find(item => item.status !== "traite") ?? pending.find(item => item.id !== id || item.kind !== kind);
  const done = row.status === "traite";
  const fine = row.kind === "pv" ? await prisma.contravention.findFirst({
    where: { id, ...scope },
    select: { numAvis: true, dateInfraction: true, heureInfraction: true, natureInfraction: true, lieuInfraction: true, montantAmende: true },
  }) : null;
  const courrier = row.kind === "courrier" ? await prisma.courrier.findFirst({ where: { id, ...scope }, select: { data: true } }) : null;
  const fields = Object.entries(done && fine ? fine : documentData(courrier?.data))
    .filter(([key, value]) => fieldLabels[key] && (typeof value === "string" || typeof value === "number") && value !== "");
  const activeCompanies = companies.filter(company => !company.isOrganizationHome && !company.archivedAt && !company.disabledAt);
  const original = row.needsCompany ? await prisma.emailScan.findFirst({
    where: { ...scope, ...(row.kind === "pv" ? { contraventionId: id } : { courrierId: id }) },
    select: { ocrText: true, fileName: true },
    orderBy: { createdAt: "asc" },
  }) : null;
  const suggestion = original ? recognizeScanSociete(original.ocrText ?? "", activeCompanies, [], original.fileName).societe : null;

  return (
    <div className="min-w-0 space-y-4">
      <Link href="/courriers" className="inline-flex items-center gap-2 text-sm font-medium text-brand-700 hover:underline"><ArrowLeft size={16} /> Tous les courriers</Link>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
            <Badge tone={done ? "success" : row.status === "partiel" ? "warning" : "neutral"}>{courrierTreatmentLabel(row.status)}</Badge>
            <span>{suggestion ? `Société proposée · ${suggestion}` : row.needsCompany ? "Société à identifier" : row.societe}</span>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">{row.title}</h1>
        </div>
        <Link href={row.detailHref} className="btn-secondary">Fiche complète</Link>
      </header>
      <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
        <div className="min-w-0 lg:sticky lg:top-24"><InlineDocument fileUrl={row.fileUrl} fileName={row.fileName} fileMime={row.fileMime} /></div>
        <div className="min-w-0 space-y-4">
          {!!fields.length && <section className="card p-4">
            <h2 className="mb-3 text-sm font-semibold">{fine ? "Informations de l’avis" : "Informations du courrier"}</h2>
            <dl className="grid gap-3 sm:grid-cols-2">
              {fields.map(([key, value]) => <div key={key} className="min-w-0"><dt className="text-xs text-slate-500">{fieldLabels[key]}</dt><dd className="break-words text-sm font-medium">{String(value)}</dd></div>)}
            </dl>
          </section>}
          {done ? (
            <section className="card space-y-4 p-5">
              <h2 className="flex items-center gap-2 font-semibold text-emerald-700"><CheckCircle2 size={20} /> {row.visible ? "Transmis au client" : "Courrier traité"}</h2>
              <Link href={next ? reviewHref(next.kind, next.id) : "/courriers"} className="btn-primary gap-2">{next ? "Continuer" : "Retour à la liste"} <ArrowRight size={16} /></Link>
            </section>
          ) : (
            <ReviewForm key={id} id={id} kind={row.kind} company={suggestion ?? (row.needsCompany ? "" : row.societe)} companies={activeCompanies.map(company => company.nom)} fine={fine} />
          )}
        </div>
      </div>
    </div>
  );
}
