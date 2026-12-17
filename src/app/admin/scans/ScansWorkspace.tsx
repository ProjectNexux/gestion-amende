"use client";

import { DeliveryBadges } from "@/components/DeliveryBadges";
import { scanNeedsReview } from "@/lib/scan-list";
import { courrierTreatmentLabel } from "@/lib/courrier-treatment";

import { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import { getEmailScanRecordHref } from "@/lib/scan-record-href";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertTriangle, ChevronDown, Clock, Eye, Mail, Loader2, X, Check, FileText, MoreHorizontal, RefreshCw } from "lucide-react";

import { DocumentViewerModal } from "@/components/DocumentViewerModal";
import { HelpHint } from "@/components/ui/HelpHint";
import { getStatusHint } from "@/lib/help-content";
import type { ReceivedScan as Scan } from "@/lib/received-scans";


const STATUS_CONFIG: Record<string, { label: string; color: string }> = {
  received: { label: "Reçu", color: "bg-blue-50 text-blue-700 border-blue-200" },
  processing: { label: "Analyse en cours", color: "bg-amber-50 text-amber-700 border-amber-200" },
  analyzed: { label: "Analysé", color: "bg-brand-50 text-brand-700 border-brand-200" },
  created: { label: "Dossier créé", color: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  error: { label: "À vérifier", color: "bg-red-50 text-red-700 border-red-200" },
  waiting_parts: { label: "En attente", color: "bg-gray-50 text-gray-700 border-gray-200" },
};

// Le glossaire d'aide utilise « Classé » pour ce même statut, affiché ici « Dossier créé ».
const STATUS_HINT_ALIASES: Record<string, string> = { "Dossier créé": "Classé" };

export function ScansWorkspace({ initialScans }: { initialScans: Scan[] }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const VALID_FILTERS = ["all", "to_review", "created", "error"] as const;
  type FilterId = (typeof VALID_FILTERS)[number];
  const rawFilter = searchParams.get("filter");
  // URL is the single source of truth (survives reload/back-navigation/shared links) — never a
  // plain useState that silently resets to "to_review" whenever the page remounts.
  const filter: FilterId = VALID_FILTERS.includes(rawFilter as FilterId) ? (rawFilter as FilterId) : "all";
  const setFilter = useCallback(
    (next: FilterId) => {
      const params = new URLSearchParams(searchParams.toString());
      params.set("filter", next);
      router.replace(`/admin/scans?${params.toString()}`, { scroll: false });
    },
    [router, searchParams]
  );
  const [visibleCount, setVisibleCount] = useState(50);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [scans, setScans] = useState<Scan[]>(initialScans);
  const [selectedScan, setSelectedScan] = useState<Scan | null>(null);
  const [viewerOpen, setViewerOpen] = useState(false);
  const [classifyOpen, setClassifyOpen] = useState(false);
  const [classifyForm, setClassifyForm] = useState({
    finalType: "certificat_immatriculation",
    visibleClient: false,
    note: "",
  });
  const [classifying, setClassifying] = useState(false);
  const [retryingId, setRetryingId] = useState<string | null>(null);

  const filingRunning = useRef(false);
  const [autoFiling, setAutoFiling] = useState(false);
  useEffect(() => {
    let mounted = true;
    async function cycle(current?: Scan[]) {
      if (document.visibilityState !== "visible") return;
      const recent = current ?? await fetchScans();
      const now = Date.now();
      const pending = recent?.some(scan => !scan.courrierId && !scan.contraventionId && (
        scan.status === "received" || (scan.status === "error" && scan.retryCount < 3) ||
        (scan.status === "analyzed" && now - Date.parse(scan.updatedAt) > 5 * 60_000) ||
        (["processing", "waiting_parts"].includes(scan.status) && now - Date.parse(scan.updatedAt) > 10 * 60_000)
      ));
      if (!pending || filingRunning.current) return;
      filingRunning.current = true;
      if (mounted) setAutoFiling(true);
      try {
        const response = await fetch("/api/scan-email/process", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ drain: true }) });
        if (!response.ok) throw new Error("Le classement automatique reprendra lors du prochain passage.");
        if (mounted) await fetchScans();
      } catch (error) {
        if (mounted) setFetchError(error instanceof Error ? error.message : "Classement automatique indisponible.");
      } finally {
        filingRunning.current = false;
        if (mounted) setAutoFiling(false);
      }
    }
    void cycle(initialScans);
    const interval = setInterval(() => { void cycle(); }, 6000);
    return () => { mounted = false; clearInterval(interval); };
  }, []);

  const fetchScans = async () => {
    try {
      const res = await fetch("/api/scan-email/list");
      if (!res.ok) throw new Error("Impossible de charger les scans. Réessayez dans quelques instants.");
      const data = await res.json();
      if (!Array.isArray(data)) throw new Error("Réponse inattendue lors du chargement des scans.");
      setScans(data);
      setFetchError(null);
      return data as Scan[];
    } catch (err) {
      console.error("Failed to fetch scans:", err);
      setFetchError(err instanceof Error ? err.message : "Impossible de charger les scans.");
    }
  };

  const filteredScans = scans.filter((scan) => {
    if (filter === "to_review") return scanNeedsReview(scan);
    if (filter === "created") return scan.status === "created";
    if (filter === "error") return scan.status === "error";
    return true;
  });

  // "Relancer l'analyse" (2026-09-23) — un scan resté bloqué à "Reçu" (import IMAP/manuel réussi
  // mais OCR jamais déclenché, ex: crash serveurless mi-traitement) n'a aucun moyen de ressortir de
  // cet état sans ce bouton. Réutilise le MÊME endpoint que EmailScanSection.tsx (aucune divergence
  // de comportement). Sans risque de doublon : processPendingEmailScans(id) ne retraite que les
  // scans dont le statut est encore received/error/processing/analyzed, jamais "created".
  const handleRetryAnalysis = async (scanId: string) => {
    setRetryingId(scanId);
    try {
      const response = await fetch("/api/scan-email/process", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: scanId }),
      });
      if (!response.ok) throw new Error("L'analyse n'a pas pu démarrer. Veuillez réessayer.");
      await fetchScans();
    } catch (err) {
      alert(`Erreur: ${err instanceof Error ? err.message : "Relance échouée"}`);
    } finally {
      setRetryingId(null);
    }
  };

  const handleClassify = async () => {
    if (!selectedScan) return;
    setClassifying(true);
    try {
      const res = await fetch("/api/scan-email/manual-classify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scanIds: [selectedScan.id],
          finalType: classifyForm.finalType,
          visibleClient: classifyForm.visibleClient,
          manualClassificationNote: classifyForm.note,
        }),
      });
      if (!res.ok) {
        const failure = await res.json().catch(() => null);
        throw new Error(typeof failure?.error === "string" ? failure.error : "Le classement a échoué. Réessayez dans quelques instants.");
      }
      await fetchScans();
      setClassifyOpen(false);
      setSelectedScan(null);
      alert("✓ Document classé avec succès");
    } catch (err) {
      alert(`Erreur: ${err instanceof Error ? err.message : "Classement échoué"}`);
    } finally {
      setClassifying(false);
    }
  };

  return (
    <div>
      <div className="max-w-7xl mx-auto">
        <div className="mb-8 flex items-start gap-2">
          <div>
            <h1 className="text-2xl font-semibold tracking-[-0.03em] text-slate-900 mb-2">Scans reçus</h1>
            <p className="text-sm text-slate-500">Les scans sont classés automatiquement dans leurs modules. Ouvrez le dossier pour vérifier les informations et transmettre aux sociétés.</p>
          </div>
          <div className="mt-1">
            <HelpHint
              text="Chaque document arrivé par e-mail ou scanner apparaît ici. L'onglet « À classer » regroupe ceux que l'analyse automatique n'a pas pu transformer en dossier — utilisez le bouton « Classer » pour terminer manuellement."
              guideHref="/aide/classer-un-document"
            />
          </div>
        </div>

        {autoFiling && <p role="status" className="flex items-center gap-2 text-sm text-brand-700"><Loader2 size={16} className="animate-spin" /> Classement automatique en cours. Les dossiers apparaissent progressivement dans leurs modules.</p>}
      <div className="mb-4 flex flex-wrap gap-3"><Link className="btn-primary" href="/admin/scans/lot">Importer des documents</Link><Link className="btn-secondary" href="/courriers/a-transmettre">Validation collective</Link></div>


        {/* Filters */}
        <div className="flex gap-4 mb-6 flex-wrap">
          {[
            { id: "to_review", label: "À classer", count: scans.filter(scanNeedsReview).length },
            { id: "created", label: "Créés", count: scans.filter(s => s.status === "created").length },
            { id: "error", label: "Erreurs", count: scans.filter(s => s.status === "error").length },
            { id: "all", label: "Tous", count: scans.length },
          ].map((f) => (
            <button
              key={f.id}
              onClick={() => { setVisibleCount(50); setFilter(f.id as FilterId); }}
              className={`px-4 py-2 rounded-lg font-medium transition ${
                filter === f.id
                  ? "bg-brand-600 text-white shadow-lg"
                  : "bg-white text-slate-700 border border-slate-200 hover:border-brand-300"
              }`}
            >
              {f.label} <span className="opacity-60">({f.count})</span>
            </button>
          ))}
        </div>

        {fetchError && <p role="alert" className="mb-4 rounded-xl bg-red-50 p-4 text-sm text-red-700">{fetchError}</p>}
        {scans.some((scan) => scan.status === "received" || scan.status === "processing") && (
          <p className="mb-4 text-sm text-slate-600">
            {scans.filter((scan) => scan.status === "received" || scan.status === "processing").length} document(s) en attente ou en cours d’analyse. Tous les types de courriers sont pris en charge.
          </p>
        )}
        {/* Scans Table */}
        <div className="bg-white rounded-xl shadow-lg overflow-hidden">
          {filteredScans.length === 0 ? (
            <div className="p-12 text-center text-slate-500">
              <FileText className="w-12 h-12 mx-auto opacity-30 mb-4" />
              <p>Aucun document trouvé</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="table-head">
                  <tr>
                    <th className="px-6 py-4 text-left text-xs font-semibold text-slate-700 uppercase tracking-wider">Date</th>
                    <th className="px-6 py-4 text-left text-xs font-semibold text-slate-700 uppercase tracking-wider">Fichier</th>
                    <th className="px-6 py-4 text-left text-xs font-semibold text-slate-700 uppercase tracking-wider">Source</th>
                    <th className="px-6 py-4 text-left text-xs font-semibold text-slate-700 uppercase tracking-wider">Statut</th>
                    <th className="px-6 py-4 text-left text-xs font-semibold text-slate-700 uppercase tracking-wider">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredScans.slice(0, visibleCount).map((scan) => {
                    const cfg = STATUS_CONFIG[scan.status] || STATUS_CONFIG.received;
                    const isNeedsReview = scanNeedsReview(scan);
                    return (
                      <tr key={scan.id} className="hover:bg-slate-50 transition">
                        <td className="px-6 py-4 whitespace-nowrap text-sm text-slate-600">
                          {new Date(scan.receivedAt).toLocaleDateString("fr-FR")}
                          <br />
                          <span className="text-xs opacity-70">
                            {new Date(scan.receivedAt).toLocaleTimeString("fr-FR", {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </span>
                        </td>
                        <td className="px-6 py-4 text-sm">
                          <div className="font-medium text-slate-900 [overflow-wrap:anywhere]" title={`Nom d’origine : ${scan.fileName}`}>{scan.displayFileName ?? scan.fileName}</div>
                          {scan.messageId.startsWith("lot-")&&scan.subject?.match(/^Original [a-z0-9]+ · pages [0-9]+ à [0-9]+$/i)&&<a className="text-xs text-brand-700 underline" href={"/api/scan-email/"+scan.subject.split(" ")[1]+"?download=1"}>PDF original · {scan.subject.split(" · ")[1]}</a>}
                          {scan.messageId.startsWith("lot-")&&<Link className="block text-xs text-brand-700 underline" href={"/courriers/a-transmettre?lot="+scan.messageId.slice(4,40)}>Vérifier le lot</Link>}
                          {(scan.courrierType || scan.contraventionId) && (
                            <div className="mt-1 text-xs text-brand-700">{scan.contraventionId ? "Contravention" : ({ document: "Courrier à vérifier", facture: "Facture", impot: "Document fiscal", mise_en_demeure: "Mise en demeure / URSSAF", certificat_immatriculation: "Certificat d’immatriculation", retard_paiement: "Retard de paiement", carte_identite: "Carte d’identité", permis_conduire: "Permis de conduire", sinistre: "Sinistre", pub: "Publicité" } as Record<string, string>)[scan.courrierType!] ?? "Courrier"}</div>
                          )}
                          <div className="text-xs text-slate-500">
                            {(scan.fileSize / 1024 / 1024).toFixed(1)} Mo
                          </div>
                        </td>
                        <td className="px-6 py-4 text-sm text-slate-600">
                          {scan.fromAddress ? (
                            <>
                              <Mail size={14} className="inline mr-1" />
                              {scan.fromAddress}
                            </>
                          ) : (
                            "Manuel"
                          )}
                        </td>
                        <td className="px-6 py-4 text-sm">
                          <span
                            title={getStatusHint(STATUS_HINT_ALIASES[cfg.label] ?? cfg.label)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs font-medium border ${cfg.color}`}
                          >
                            {scan.status === "processing" ? (
                              <Loader2 size={12} className="animate-spin" />
                            ) : scan.status === "error" ? (
                              <AlertTriangle size={12} />
                            ) : scan.status === "created" ? (
                              <Check size={12} />
                            ) : (
                              <Clock size={12} />
                            )}
                            {cfg.label}
                          </span>
                          {scan.delivery && <DeliveryBadges status={scan.delivery} />}
                          {scan.treatment && <p className={`mt-1 text-xs font-medium ${scan.treatment === "traite" ? "text-emerald-700" : "text-slate-600"}`}>{courrierTreatmentLabel(scan.treatment)}</p>}
                        </td>
                        <td className="px-6 py-4 text-sm space-x-2">
                          <button
                            onClick={() => {
                              setSelectedScan(scan);
                              setViewerOpen(true);
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium"
                          >
                            <Eye size={12} /> Voir
                          </button>
                          {getEmailScanRecordHref(scan) && (
                            <Link href={`/courriers/traitement?kind=${scan.contraventionId ? "pv" : "courrier"}&id=${encodeURIComponent((scan.contraventionId ?? scan.courrierId)!)}`} className="inline-flex items-center gap-1 rounded bg-brand-50 px-3 py-1.5 text-xs font-medium text-brand-700">
                              {scan.treatment === "traite" ? "Ouvrir" : "Traiter le document"}
                            </Link>
                          )}
                          {isNeedsReview && (
                            <button
                              onClick={() => {
                                setSelectedScan(scan);
                                setClassifyOpen(true);
                              }}
                              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs rounded bg-brand-100 hover:bg-brand-200 text-brand-700 font-medium"
                            >
                              Classer
                            </button>
                          )}
                          {(scan.status === "received" || scan.status === "error") && (
                            <button
                              onClick={() => handleRetryAnalysis(scan.id)}
                              disabled={retryingId === scan.id}
                              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs rounded bg-amber-100 hover:bg-amber-200 text-amber-700 font-medium disabled:opacity-50"
                            >
                              {retryingId === scan.id ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}
                              Relancer l&apos;analyse
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {filteredScans.length > visibleCount && (
          <button type="button" onClick={() => setVisibleCount((count) => count + 50)} className="mt-4 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700">
            Afficher les documents suivants ({Math.min(visibleCount, filteredScans.length)} sur {filteredScans.length})
          </button>
        )}

        {/* Document Viewer Modal */}
        {selectedScan && viewerOpen && (
          <DocumentViewerModal
            open={viewerOpen}
            onClose={() => {
              setViewerOpen(false);
              setSelectedScan(null);
            }}
            fileUrl={`/api/scan-email/${selectedScan.id}`}
            downloadUrl={`/api/scan-email/${selectedScan.id}?download=1`}
            fileName={selectedScan.displayFileName ?? selectedScan.fileName}
            fileMime={selectedScan.fileMime}
            expanded={false}
            onToggleExpand={() => {}}
          />
        )}

        {/* Classify Modal */}
        {selectedScan && classifyOpen && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-50">
            <div className="bg-white rounded-xl shadow-2xl w-full max-w-md">
              <div className="flex justify-between items-center p-6 border-b">
                <h3 className="font-semibold text-slate-900">Classer le document</h3>
                <button
                  onClick={() => {
                    setClassifyOpen(false);
                    setSelectedScan(null);
                  }}
                  className="p-1 hover:bg-slate-100 rounded"
                >
                  <X size={20} />
                </button>
              </div>
              <div className="p-6 space-y-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Type de document
                  </label>
                  <select
                    value={classifyForm.finalType}
                    onChange={(e) =>
                      setClassifyForm({ ...classifyForm, finalType: e.target.value })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
                  >
                    <option value="contravention">Contravention</option>
                    <option value="mise_en_demeure">Mise en demeure</option>
                    <option value="retard_paiement">Retard de paiement</option>
                    <option value="certificat_immatriculation">Certificat d'immatriculation</option>
                    <option value="urssaf">URSSAF</option>
                    <option value="sinistre">Sinistre</option>
                    <option value="facture">Facture</option>
                    <option value="impot">Impôt</option>
                    <option value="permis_conduire">Permis de conduire</option>
                    <option value="carte_identite">Carte d'identité</option>
                    <option value="pub">Publicité</option>
                    <option value="document">Autre</option>
                  </select>
                </div>

                <div className="flex items-center">
                  <input
                    type="checkbox"
                    disabled checked={false}
                    onChange={(e) =>
                      setClassifyForm({ ...classifyForm, visibleClient: e.target.checked })
                    }
                    className="rounded border-slate-300"
                    id="visible-client"
                  />
                  <label htmlFor="visible-client" className="ml-2 text-sm font-medium text-slate-700">
                    Portail masqué jusqu’à la transmission
                  </label>
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Note (optionnelle)
                  </label>
                  <textarea
                    value={classifyForm.note}
                    onChange={(e) =>
                      setClassifyForm({ ...classifyForm, note: e.target.value })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-500 resize-none"
                    rows={3}
                    placeholder="Ex: Document analysé manuellement, vérification nécessaire..."
                  />
                </div>

                <div className="flex gap-2 pt-4">
                  <button
                    onClick={() => {
                      setClassifyOpen(false);
                      setSelectedScan(null);
                    }}
                    className="flex-1 px-4 py-2 border border-slate-300 text-slate-700 rounded-lg font-medium hover:bg-slate-50"
                  >
                    Annuler
                  </button>
                  <button
                    onClick={handleClassify}
                    disabled={classifying}
                    className="flex-1 px-4 py-2 bg-brand-600 text-white rounded-lg font-medium hover:bg-brand-700 disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    {classifying && <Loader2 size={16} className="animate-spin" />}
                    Classer
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
