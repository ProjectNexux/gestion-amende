"use client";
import { DeliveryBadges } from "@/components/DeliveryBadges";
import type { Delivery } from "@/lib/fine-delivery-status";
import { useEffect, useRef, useState } from "react";
import { loadQueueFine } from "./actions";
import { updateContraventionAction } from "../actions";
import ContraventionForm from "@/components/ContraventionForm";
import { TransmettreClientButton } from "@/components/TransmettreClientModal";
import { DocumentViewerModal } from "@/components/DocumentViewerModal";
import { fmtMoney } from "@/lib/utils";

type Item = { id: string; numDossier: string; societe: string; numAvis: string | null; immatriculationOcr: string | null; natureInfraction: string | null; dateInfraction: string | null; montantAmende: number | null; sent: boolean; delivery: Delivery };
type Detail = Awaited<ReturnType<typeof loadQueueFine>>;
export function FineBatchWorkspace({ items }: { items: Item[] }) {
  const [mobileView, setMobileView] = useState<"form" | "document">("form");
  const [tab, setTab] = useState<"queue" | "batch">("queue");
  const [all, setAll] = useState(false);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [sent, setSent] = useState<Set<string>>(new Set(items.filter(i => i.sent).map(i => i.id)));
  const [queue, setQueue] = useState(items.filter(i => !i.sent).map(i => i.id));
  const [position, setPosition] = useState(0);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [finished, setFinished] = useState(false);
  const request = useRef(0);
  const formContainer = useRef<HTMLDivElement>(null);
  const dirty = () => formContainer.current?.querySelector('form[data-dirty="true"]');
  function canLeave() { if (busy || saving) return false; return !dirty() || window.confirm("Des modifications ne sont pas enregistrées. Les abandonner pour continuer ?"); }
  useEffect(() => {
    const guard = (event: MouseEvent) => {
      const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!anchor || anchor.getAttribute("target") === "_blank") return;
      if (busy || saving || (dirty() && !window.confirm("Des modifications ne sont pas enregistrées. Quitter sans les enregistrer ?"))) { event.preventDefault(); event.stopPropagation(); }
    };
    document.addEventListener("click", guard, true);
    return () => document.removeEventListener("click", guard, true);
  }, [busy, saving]);
  async function open(index: number, ids = queue) {
    const version = ++request.current;
    if (!ids[index]) { setFinished(true); return; }
    setBusy(true); setError("");
    try { const result = await loadQueueFine(ids[index]); if (version === request.current) { setDetail(result); setPosition(index); setFinished(false); } }
    catch { if (version === request.current) setError("Impossible de charger cet avis. Réessayez : vos saisies restent sur l’écran."); }
    finally { if (version === request.current) setBusy(false); }
  }
  useEffect(() => { void open(0); return () => { request.current++; }; }, []); // fixed queue snapshot; processed records never disappear under the cursor
  const filtered = items.filter(i => (all || !sent.has(i.id)) && `${i.numDossier} ${i.societe} ${i.numAvis ?? ""} ${i.immatriculationOcr ?? ""}`.toLocaleLowerCase("fr").includes(search.toLocaleLowerCase("fr")));
  function toggle(id: string) { setSelected(previous => { const next = new Set(previous); next.has(id) ? next.delete(id) : next.add(id); return next; }); }
  function startSelected() { if (!canLeave()) return; const ids = items.filter(i => selected.has(i.id)).map(i => i.id); if (!ids.length) return; setQueue(ids); setTab("queue"); void open(0, ids); }
  function delivered(ids: string[]) { setSent(previous => new Set([...previous, ...ids])); setSelected(previous => new Set([...previous].filter(id => !ids.includes(id)))); }
  return <div className="min-w-0 space-y-4">
    <div className="flex flex-wrap gap-2"><button className={tab === "queue" ? "btn-primary" : "btn-secondary"} onClick={() => { if (canLeave()) setTab("queue"); }}>Vérifier à la suite ({queue.length})</button><button className={tab === "batch" ? "btn-primary" : "btn-secondary"} onClick={() => { if (canLeave()) setTab("batch"); }}>Sélection et envoi groupé</button></div>
    {tab === "batch" ? <section className="min-w-0 space-y-3">
      <div className="card flex flex-wrap items-center gap-3 p-4"><input aria-label="Rechercher une amende" className="field min-w-0 basis-full sm:flex-1 sm:basis-0" placeholder="Société, plaque, numéro d’avis…" value={search} onChange={e => setSearch(e.target.value)} /><label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={all} onChange={e => setAll(e.target.checked)} />Inclure les amendes déjà envoyées</label></div>
      <div className="xl:sticky xl:top-20 z-20 flex flex-wrap items-center gap-2 rounded-xl border bg-white p-3 shadow-sm"><strong className="text-sm">{selected.size} sélectionnée(s)</strong><button className="btn-secondary" onClick={() => setSelected(new Set(filtered.filter(i => !sent.has(i.id)).map(i => i.id)))} aria-label="Sélectionner toutes les amendes à envoyer affichées">Tout sélectionner</button><button className="btn-secondary" onClick={() => setSelected(new Set())}>Tout désélectionner</button><button className="btn-secondary" disabled={!selected.size} onClick={startSelected}>Vérifier la sélection</button>{<TransmettreClientButton kind="contravention" id={[...selected][0]} batchIds={[...selected]} batchLabels={Object.fromEntries(items.map(i => [i.id, `${i.numDossier} · ${i.societe} · ${i.immatriculationOcr || "Plaque à vérifier"}`]))} onBatchComplete={delivered} />}</div>
      <p className="text-sm text-slate-500">Pour l’envoi groupé, toutes les amendes sélectionnées seront transmises aux sociétés que vous choisirez. Les dossiers déjà transmis ne sont pas renvoyés.</p>
      <div className="space-y-2">{filtered.map(item => <label key={item.id} className={`card flex cursor-pointer items-start gap-3 p-4 ${selected.has(item.id) ? "border-brand-400 bg-brand-50" : "hover:bg-slate-50"}`}><input aria-label={`Sélectionner ${item.numDossier} — ${item.societe}`} type="checkbox" className="mt-1 h-5 w-5 shrink-0" checked={selected.has(item.id)} disabled={sent.has(item.id)} onChange={() => toggle(item.id)} /><span className="min-w-0 flex-1"><strong className="block [overflow-wrap:anywhere]">{item.numDossier} · {item.societe}</strong><span className="block text-sm text-slate-600">{item.immatriculationOcr || "Plaque à vérifier"} · {item.dateInfraction || "Date à vérifier"} · {fmtMoney(item.montantAmende)}</span><span className="block text-sm [overflow-wrap:anywhere]">{item.natureInfraction || "Infraction à vérifier"}</span>{sent.has(item.id) && !item.delivery.sent ? <span className="text-sm text-emerald-700">Transmis · actualiser pour vérifier le portail</span> : <DeliveryBadges status={item.delivery} />}</span></label>)}{!filtered.length && <p className="card p-5">Aucune amende dans cette sélection.</p>}</div>
    </section> : <>
      <div className="sticky top-20 z-20 flex flex-wrap items-center gap-2 rounded-xl border bg-white p-3 shadow-sm"><strong className="mr-auto text-sm">{queue.length ? `${position + 1} / ${queue.length}` : "Aucun avis à traiter"}</strong><button disabled={busy || saving || position === 0} className="btn-secondary disabled:opacity-40" onClick={() => { if (canLeave()) void open(position - 1); }}>← Précédente</button><button disabled={busy || saving || !queue.length || finished} className="btn-secondary disabled:opacity-40" onClick={() => { if (canLeave()) void open(position + 1); }} title="Passer à la suivante sans modifier cette amende">Passer →</button>{detail && !finished && <button type="submit" name="saveOnly" value="1" form="queue-fine-form" disabled={busy || saving} className="btn-secondary">Enregistrer seulement</button>}</div>
      <div className="flex gap-2 xl:hidden"><button className={mobileView === "form" ? "btn-primary" : "btn-secondary"} onClick={() => setMobileView("form")}>Informations à vérifier</button><button className={mobileView === "document" ? "btn-primary" : "btn-secondary"} onClick={() => setMobileView("document")}>Avis original</button></div>
      {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-700">{error}<button className="btn-secondary ml-2" onClick={() => void open(position)}>Réessayer</button></div>}
      {finished || !queue.length ? <div className="card space-y-3 p-5"><h2 className="text-lg font-semibold">{queue.length ? "Fin de la file de vérification" : "Aucune amende à envoyer"}</h2><p>La vérification n’envoie pas les documents. Retrouvez-les dans la sélection pour les transmettre ensemble.</p><button className="btn-primary" onClick={() => { setSelected(new Set(queue.filter(id => !sent.has(id)))); setTab("batch"); }}>Passer à l’envoi groupé</button></div> : detail ? <div className="grid min-w-0 grid-cols-1 items-start gap-4 xl:grid-cols-2" aria-busy={busy}>
        <section className={`card min-w-0 space-y-3 p-3 xl:sticky xl:top-40 ${mobileView === "document" ? "" : "hidden xl:block"}`}><h2 className="font-semibold [overflow-wrap:anywhere]">Avis original · {detail.fine.numDossier}</h2>{detail.document ? <><a className="btn-secondary" href={`/api/contraventions/${detail.fine.id}/document`} target="_blank" rel="noreferrer">Ouvrir l’original dans un onglet</a><DocumentViewerModal key={detail.fine.id} open embedded expanded={false} onClose={() => {}} onToggleExpand={() => {}} fileUrl={`/api/contraventions/${detail.fine.id}/document`} downloadUrl={`/api/contraventions/${detail.fine.id}/document?download=1`} fileName={detail.document.name} fileMime={detail.document.mime} /></> : <p className="p-4 text-sm text-amber-700">Aucun document original lié à cette amende.</p>}</section>
        <section ref={formContainer} className={`min-w-0 ${mobileView === "form" ? "" : "hidden xl:block"}`} key={`${detail.fine.id}:${detail.fine.updatedAt.toISOString()}`}><h2 className="mb-3 text-lg font-semibold">{detail.fine.numDossier} · {detail.fine.societe}</h2><fieldset disabled={busy || saving} className="min-w-0"><ContraventionForm lockIdentity formId="queue-fine-form" initial={detail.fine} vehicules={detail.vehicles} conducteurs={detail.drivers} submitLabel="Enregistrer et suivante →" action={async data => { setSaving(true); try { await updateContraventionAction(detail.fine.id, data); await open(data.get("saveOnly") === "1" ? position : position + 1); } finally { setSaving(false); } }} /></fieldset></section>
      </div> : <p role="status" className="card p-5">Chargement du premier avis…</p>}
    </>}
  </div>;
}
