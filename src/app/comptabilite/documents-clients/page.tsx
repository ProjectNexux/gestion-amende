import Link from "next/link";
import { notFound } from "next/navigation";
import { requireSociete } from "@/lib/auth";
import { getCurrentOrganizationId } from "@/lib/org-scope";
import { prisma } from "@/lib/prisma";
import { ACCOUNTING_DOCUMENT_CATEGORIES, isAccountingDocumentCategory } from "@/lib/accounting-documents";
import { DocumentViewerTrigger } from "@/components/DocumentViewerTrigger";
import { UploadDocumentForm } from "./UploadDocumentForm";

export const dynamic = "force-dynamic";
export default async function AccountingDocumentsPage({ searchParams }: { searchParams: Promise<{ client?: string }> }) {
  await requireSociete();
  const organizationId = await getCurrentOrganizationId();
  if (!organizationId) notFound();
  const clients = await prisma.societe.findMany({ where: { organizationId, isOrganizationHome: false }, orderBy: { nom: "asc" }, select: { id: true, nom: true, archivedAt: true } });
  const { client } = await searchParams;
  const selected = clients.find(c => c.id === client);
  if (client && !selected) notFound();
  const documents = selected ? await prisma.accountingClientDocument.findMany({ where: { organizationId, societeId: selected.id }, orderBy: { createdAt: "desc" }, select: { id: true, category: true, fileName: true, fileMime: true, fileSize: true, createdAt: true } }) : [];
  return <div className="mx-auto max-w-4xl space-y-5">
    <Link href="/comptabilite" className="text-sm text-brand-600">← Comptabilité</Link>
    <h1 className="text-2xl font-semibold">Documents clients</h1>
    <p className="text-slate-600">Retrouvez les Kbis, RIB et autres pièces de chaque client. Consultez-les ou téléchargez-les à tout moment.</p>
    <form method="get" className="card space-y-3 p-5">
      <label className="block text-sm font-medium">Client<select name="client" className="field mt-2" defaultValue={selected?.id ?? ""} required><option value="">Sélectionner un client</option>{clients.map(c => <option key={c.id} value={c.id}>{c.nom}{c.archivedAt ? " (archivé)" : ""}</option>)}</select></label>
      <button className="btn-secondary" disabled={!clients.length}>Afficher les documents</button>
      {!clients.length && <p className="text-sm text-slate-500">Ajoutez d’abord une société cliente dans votre organisation.</p>}
    </form>
    {selected && <>
      <h2 className="text-xl font-semibold">{selected.nom}</h2>
      <UploadDocumentForm key={selected.id} clientId={selected.id} />
      <section className="space-y-3" aria-label="Documents enregistrés">
        <h2 className="font-semibold">Documents enregistrés ({documents.length})</h2>
        {!documents.length && <p className="card p-5 text-slate-500">Aucun document pour ce client. Joignez son premier Kbis ou RIB ci-dessus.</p>}
        {documents.map(doc => { const url = `/api/comptabilite/documents-clients/${doc.id}`; return <article key={doc.id} className="card flex flex-wrap items-center justify-between gap-4 p-5">
          <div className="min-w-0"><p className="font-semibold">{isAccountingDocumentCategory(doc.category) ? ACCOUNTING_DOCUMENT_CATEGORIES[doc.category] : "Document"}</p><p className="break-all text-sm">{doc.fileName}</p><p className="mt-1 text-xs text-slate-500">Ajouté le {doc.createdAt.toLocaleDateString("fr-FR")} · {(doc.fileSize / 1024 / 1024).toLocaleString("fr-FR", { maximumFractionDigits: 2 })} Mo</p></div>
          <div className="flex flex-wrap gap-2"><DocumentViewerTrigger fileUrl={url} downloadUrl={`${url}?download=1`} fileName={doc.fileName} fileMime={doc.fileMime} className="btn-secondary">Visualiser</DocumentViewerTrigger><a href={`${url}?download=1`} className="btn-secondary">Télécharger</a></div>
        </article>; })}
      </section>
    </>}
  </div>;
}
