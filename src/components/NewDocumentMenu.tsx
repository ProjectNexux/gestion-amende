"use client";
import { uploadDocument } from "@/lib/upload-document-client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter } from "next/navigation";
import {
  FilePlus2, Upload, FileText, Image as ImageIcon, X, Loader2, CheckCircle2,
  AlertTriangle, ArrowRight, Copy, Receipt, Landmark, Car, Users, IdCard,
} from "lucide-react";
import { ScanUploadQueue } from "@/components/ScanUploadQueue";
import { Modal } from "@/components/ui/Modal";
import { Badge } from "@/components/ui/Badge";
import { DOCUMENT_TYPE_LABELS, DOCUMENT_FIELD_LABELS } from "@/lib/document-labels-shared";
import type { DocumentAnalysis, DuplicateMatch, DuplicateAction, ConfidenceLabel } from "@/lib/document-import";

type Step = "batch" | "select" | "analyzing" | "review" | "duplicate-file" | "result";

const SHORTCUTS = [
  { href: "/comptabilite/factures/new", label: "Ajouter une facture", icon: Receipt },
  { href: "/comptabilite/impots/new", label: "Ajouter un document fiscal", icon: Landmark },
  { href: "/vehicules", label: "Ajouter un véhicule", icon: Car },
  { href: "/conducteurs", label: "Ajouter un conducteur", icon: Users },
  { href: "/courriers/certificats-immatriculation", label: "Ajouter un certificat", icon: IdCard },
];

const TYPE_LABELS = DOCUMENT_TYPE_LABELS;
const FIELD_LABELS = DOCUMENT_FIELD_LABELS;


function confidenceTone(label: ConfidenceLabel): "success" | "warning" | "danger" {
  if (label === "Élevée") return "success";
  if (label === "Moyenne") return "warning";
  return "danger";
}

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} Mo`;
}

// A 500 (e.g. transient DB/network outage) can come back with an empty or non-JSON body —
// res.json() would then throw its own cryptic "unexpected end of data" error instead of ours.
async function safeJson(res: Response): Promise<Record<string, unknown>> {
  const text = await res.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
}

export function NewDocumentMenu({ className, compact = false }: { className?: string; compact?: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const [batchFiles, setBatchFiles] = useState<File[]>([]);
  const [batchState, setBatchState] = useState({ pending: 0, failed: 0 });
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<Step>("select");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [confirmingClose, setConfirmingClose] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [scanId, setScanId] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<DocumentAnalysis | null>(null);
  const [duplicate, setDuplicate] = useState<DuplicateMatch | null>(null);
  const [duplicateFileInfo, setDuplicateFileInfo] = useState<{ id: string; fileName: string; status: string; contraventionId: string | null; courrierId: string | null } | null>(null);
  const [finalType, setFinalType] = useState<string>("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [duplicateAction, setDuplicateAction] = useState<DuplicateAction>("ignorer");
  const [result, setResult] = useState<{ redirectPath?: string; societe?: string } | null>(null);
  // "Envoyer vers l'espace client" (2026-09-01): only populated for admins (see /api/documents/
  // import response) — lets the reviewer pick which société the document actually belongs to and
  // expose it immediately in that société's client portal, instead of it always staying filed
  // under the admin's own société.
  const [societes, setSocietes] = useState<string[]>([]);
  const [targetSociete, setTargetSociete] = useState<string>("");
  const [sendToClient, setSendToClient] = useState(true);

  function resetAll() {
    setStep("select");
    setBatchFiles([]);
    setBatchState({ pending: 0, failed: 0 });
    setError(null);
    setFile(null);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setScanId(null);
    setAnalysis(null);
    setDuplicate(null);
    setDuplicateFileInfo(null);
    setFinalType("");
    setFields({});
    setDuplicateAction("ignorer");
    setResult(null);
    setSocietes([]);
    setTargetSociete("");
    setSendToClient(true);
  }

  function closeModal() {
    setOpen(false);
    setConfirmingClose(false);
    resetAll();
  }

  // "Unsaved changes" guard (spec §6): once a file has been picked (or further, e.g. mid-review),
  // there is something to lose — closing before "result" then asks for confirmation instead of
  // silently discarding it. Nothing to lose yet ("select" with no file) closes immediately.
  const hasUnsavedChanges = (!!file && step !== "result" && step !== "duplicate-file") || (step === "batch" && batchState.failed > 0);

  function requestClose() {
    if (step === "batch" && batchState.pending > 0) { setError("L’envoi est en cours. Attendez la fin avant de fermer cette fenêtre."); return; }
    if (hasUnsavedChanges) {
      setConfirmingClose(true);
      return;
    }
    closeModal();
  }

  function goBackToSelect() {
    setStep("select");
    setError(null);
  }

  // Generic auto-close on route change (spec §3): watches `pathname` itself rather than wiring a
  // handler onto every sidebar link, so any current/future route closes the modal automatically —
  // no confirmation here, navigation already happened, the user already decided to leave.
  const openedAtPathname = useRef(pathname);
  useEffect(() => {
    if (open && pathname !== openedAtPathname.current && !(step === "batch" && batchState.pending > 0)) {
      closeModal();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  const handleFile = useCallback((f: File) => {
    setError(null);
    setFile(f);
    if (f.type.startsWith("image/")) setPreviewUrl(URL.createObjectURL(f));
    else setPreviewUrl(null);
  }, []);

  function handleFiles(files: FileList | File[]) {
    const list = Array.from(files);
    if (!list.length) return;
    if (list.length === 1) { handleFile(list[0]); return; }
    setError(null); setBatchFiles(list); setBatchState({ pending: list.length, failed: 0 }); setStep("batch");
  }

  async function submitConfirm(payload: {
    scanId: string;
    finalType: string;
    fields: Record<string, string>;
    duplicate: DuplicateMatch;
    duplicateAction: DuplicateAction;
    societe: string;
    visibleClient: boolean;
  }) {
    const res = await fetch(`/api/documents/${payload.scanId}/confirm`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        finalType: payload.finalType,
        fields: payload.fields,
        duplicate: payload.duplicate,
        duplicateAction: payload.duplicateAction,
        societe: payload.societe,
        visibleClient: payload.visibleClient,
      }),
    });
    const json = await safeJson(res);
    if (!res.ok) {
      throw new Error(
        typeof json.error === "string"
          ? json.error
          : `Le serveur n'a pas répondu correctement (HTTP ${res.status}). Vérifiez la connexion à la base de données et réessayez.`,
      );
    }
    return json as { redirectPath?: string; societe?: string };
  }

  async function analyze() {
    if (!file) return;
    setLoading(true);
    setError(null);
    setStep("analyzing");
    try {
      const res = await uploadDocument(file);
      const json = await safeJson(res);
      if (!res.ok) {
        throw new Error(
          typeof json.error === "string"
            ? json.error
            : `Le serveur n'a pas répondu correctement (HTTP ${res.status}). Vérifiez la connexion à la base de données et réessayez.`,
        );
      }

      if (json.duplicateFile) {
        setDuplicateFileInfo(json.existingScan as typeof duplicateFileInfo);
        setStep("duplicate-file");
        return;
      }
      if (json.status === "error") {
        setError(typeof json.error === "string" ? json.error : "Analyse impossible.");
        setStep("select");
        return;
      }

      const analysisResult = json.analysis as DocumentAnalysis;
      const scanIdValue = json.id as string;
      const duplicateMatch = (json.duplicate as DuplicateMatch) ?? null;
      const initialFields: Record<string, string> = {};
      Object.entries(analysisResult.fields as Record<string, unknown>).forEach(([k, v]) => {
        initialFields[k] = v === null || v === undefined ? "" : String(v);
      });
      const societesList = (json.societes as string[]) ?? [];
      const defaultSociete = (json.defaultSociete as string) ?? "";
      // Destinataire auto-detection: file the document under whichever known société it actually
      // names, instead of always defaulting to the uploader's own société.
      const detectedSociete = (json.detectedSociete as string | null) ?? null;
      const targetSocieteValue = detectedSociete ?? defaultSociete;

      setScanId(scanIdValue);
      setAnalysis(analysisResult);
      setDuplicate(duplicateMatch);
      setFinalType(analysisResult.type);
      setFields(initialFields);
      setDuplicateAction("ignorer");
      setSocietes(societesList);
      setTargetSociete(targetSocieteValue);

      // No conflicting duplicate: file it straight into its section, no manual review needed —
      // a genuine potential-duplicate match (numAvis/immat/référence already existing) is the
      // only case that still requires a human decision (ignorer/rattacher/créer quand même).
      if (!duplicateMatch) {
        const saved = await submitConfirm({
          scanId: scanIdValue,
          finalType: analysisResult.type,
          fields: initialFields,
          duplicate: null,
          duplicateAction: "ignorer",
          societe: targetSocieteValue,
          // A confidently auto-detected client (different from the uploader's own société) means
          // the document is genuinely theirs — publish it straight to their espace client. Falls
          // back to hidden when nothing was detected (stays under the uploader's own société).
          visibleClient: !!detectedSociete && detectedSociete !== defaultSociete,
        });
        setResult(saved);
        setStep("result");
        router.refresh();
        return;
      }

      setStep("review");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur inattendue.");
      setStep("select");
    } finally {
      setLoading(false);
    }
  }

  async function confirmAndSave() {
    if (!scanId) return;
    setLoading(true);
    setError(null);
    try {
      const saved = await submitConfirm({ scanId, finalType, fields, duplicate, duplicateAction, societe: targetSociete, visibleClient: sendToClient });
      setResult(saved);
      setStep("result");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur inattendue.");
    } finally {
      setLoading(false);
    }
  }

  const isImage = !!file && (file.type.startsWith("image/") || /\.(png|jpe?g|webp|tif|tiff|bmp)$/i.test(file.name));
  const isPdf = !!file && (file.type === "application/pdf" || /\.pdf$/i.test(file.name));

  return (
    <div className={className}>
      <button type="button" onClick={() => { openedAtPathname.current = pathname; setOpen(true); }} aria-label="Nouveau document" title="Nouveau document" className={`btn-primary min-h-11 ${compact ? "h-11 w-11 shrink-0 px-0 xl:w-auto xl:px-4" : ""}`}>
        <FilePlus2 size={16} />
        <span className={compact ? "sr-only xl:not-sr-only" : undefined}>Nouveau document</span>
      </button>

      <Modal
        open={open}
        onClose={requestClose}
        onBack={step === "review" ? goBackToSelect : undefined}
        title={
          step === "batch" ? "Ajouter plusieurs documents" :
          step === "select" ? "Ajouter un ou plusieurs documents" :
          step === "analyzing" ? "Analyse en cours…" :
          step === "review" ? "Document analysé" :
          step === "duplicate-file" ? "Document déjà importé" :
          "Import terminé"
        }
        className="max-w-2xl"
        overlayClassName="z-[100]"
        footer={
          <>
            {step === "batch" && <button disabled={batchState.pending > 0} className="btn-secondary disabled:opacity-50" onClick={requestClose}>{batchState.pending > 0 ? "Envoi en cours…" : "Fermer"}</button>}
            {step === "select" && file && (
              <>
                <button className="btn-secondary" onClick={() => { setFile(null); setPreviewUrl(null); }}>Changer / supprimer</button>
                <button className="btn-primary" onClick={analyze}>Analyser le document</button>
              </>
            )}
            {step === "review" && (
              <>
                <button className="btn-secondary" onClick={requestClose}>Annuler</button>
                <button className="btn-primary" disabled={loading} onClick={confirmAndSave}>
                  {loading ? <Loader2 size={14} className="inline animate-spin mr-1" /> : null}
                  Confirmer et enregistrer
                </button>
              </>
            )}
            {step === "duplicate-file" && (
              <button className="btn-primary" onClick={closeModal}>Fermer</button>
            )}
            {step === "result" && (
              <>
                <button className="btn-secondary" onClick={closeModal}>Fermer</button>
                {result?.redirectPath && (
                  <a href={result.redirectPath} className="btn-primary">Ouvrir le document classé</a>
                )}
              </>
            )}
          </>
        }
      >
        {error && (
          <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</div>
        )}

        {step === "batch" && <div className="space-y-3"><p className="text-sm text-slate-500">Chaque original est enregistré séparément. AdminOptimove classe ensuite les documents automatiquement dans leurs modules. Aucun envoi aux clients n’est effectué par cet import.</p><ScanUploadQueue initialFiles={batchFiles} documents onQueueChange={setBatchState} onImported={() => router.refresh()} /><a href="/admin/scans?filter=all" className="btn-secondary" onClick={event => { if (batchState.pending) { event.preventDefault(); requestClose(); } }}>Retrouver les documents importés</a></div>}
        {step === "select" && (
          <div className="space-y-4">
            <p className="text-sm text-slate-500">Importez un ou plusieurs documents. AdminOptimove les analysera et les enregistrera automatiquement dans les bonnes sections.</p>

            {!file ? (
              <div
                onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => { e.preventDefault(); setDragOver(false); handleFiles(e.dataTransfer.files); }}
                onClick={() => fileInputRef.current?.click()}
                className={
                  "flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed p-10 text-center transition " +
                  (dragOver ? "border-brand-500 bg-brand-50" : "border-slate-200 hover:border-slate-300 hover:bg-slate-50")
                }
              >
                <Upload className="text-slate-400" size={28} />
                <p className="text-sm font-medium text-slate-700">Glissez-déposez vos fichiers ou cliquez pour en sélectionner plusieurs</p>
                <p className="text-xs text-slate-500">PDF, JPG, JPEG ou PNG · 25 Mo maximum par fichier, selon l’hébergement.</p>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  aria-label="Sélectionner des documents"
                  accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                  className="hidden"
                  onChange={(e) => { if (e.target.files) handleFiles(e.target.files); e.target.value = ""; }}
                />
              </div>
            ) : (
              <div className="flex items-center gap-4 rounded-xl border border-slate-200 p-4">
                {isImage && previewUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={previewUrl} alt="Aperçu" className="h-20 w-20 rounded-lg object-cover" />
                ) : (
                  <div className="grid h-20 w-20 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-400">
                    {isPdf ? <FileText size={28} /> : <ImageIcon size={28} />}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-slate-800">{file.name}</p>
                  <p className="text-xs text-slate-500">{isPdf ? "PDF" : file.type} · {formatSize(file.size)}</p>
                </div>
                <button onClick={() => { setFile(null); setPreviewUrl(null); }} aria-label="Retirer" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100">
                  <X size={16} />
                </button>
              </div>
            )}

            <div className="border-t border-slate-100 pt-3">
              <p className="mb-2 text-xs font-medium text-slate-400">Ou choisissez un type précis :</p>
              <div className="flex flex-wrap gap-2">
                {SHORTCUTS.map((s) => (
                  <a key={s.href} href={s.href} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-600 hover:bg-slate-50">
                    <s.icon size={13} className="text-slate-400" /> {s.label}
                  </a>
                ))}
              </div>
            </div>
          </div>
        )}

        {step === "analyzing" && (
          <div className="flex flex-col items-center justify-center gap-4 py-12 text-center">
            <div className="relative">
              <Loader2 className="animate-spin text-brand-600" size={34} />
              <div className="absolute inset-0 rounded-full border-2 border-brand-200/60" />
            </div>
            <div className="space-y-1">
              <p className="text-base font-semibold text-slate-800">Analyse OCR en cours…</p>
              <p className="text-sm text-slate-600">Lecture du document, extraction du texte et reconnaissance du type…</p>
            </div>
            <div className="w-full max-w-md">
              <div className="h-2 overflow-hidden rounded-full bg-slate-200">
                <div className="h-full w-1/2 animate-[pulse_1.6s_ease-in-out_infinite] rounded-full bg-gradient-to-r from-brand-500 to-blue-500" />
              </div>
            </div>
            <p className="text-xs text-slate-500">Cela peut prendre quelques secondes selon la taille du document et le format importé.</p>
          </div>
        )}

        {step === "duplicate-file" && duplicateFileInfo && (
          <div className="space-y-3">
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
              <p className="font-medium">Ce fichier a déjà été importé précédemment (« {duplicateFileInfo.fileName} »).</p>
              <p className="mt-1 text-xs">Aucun doublon n&apos;a été créé.</p>
            </div>
            {(duplicateFileInfo.contraventionId || duplicateFileInfo.courrierId) && (
              <a
                href={duplicateFileInfo.contraventionId ? `/contraventions/${duplicateFileInfo.contraventionId}` : `/courriers`}
                className="inline-flex items-center gap-1 text-sm text-[var(--color-brand)] hover:underline"
              >
                Ouvrir le document existant <ArrowRight size={14} />
              </a>
            )}
          </div>
        )}

        {step === "review" && analysis && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4 rounded-xl border border-slate-200 p-4">
              <div>
                <p className="text-xs font-medium text-slate-400">Type détecté</p>
                <p className="text-base font-semibold text-slate-800">{TYPE_LABELS[analysis.type] ?? analysis.type}</p>
              </div>
              <div>
                <p className="text-xs font-medium text-slate-400">Confiance</p>
                <Badge tone={confidenceTone(analysis.confidenceLabel)}>{analysis.confidenceLabel}</Badge>
              </div>
            </div>

            {analysis.type === "inconnu" && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                <AlertTriangle size={16} className="mt-0.5 shrink-0" />
                <p>Le type de ce document n&apos;a pas pu être déterminé avec certitude. Il sera enregistré comme « Document à classer » dans Tous les courriers, sauf si vous choisissez une catégorie manuellement ci-dessous.</p>
              </div>
            )}

            {duplicate && (
              <div className="space-y-2 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900">
                <p className="flex items-center gap-1.5 font-medium"><Copy size={14} /> Doublon potentiel : {duplicate.label}</p>
                <div className="flex flex-wrap gap-3">
                  <label className="inline-flex items-center gap-1.5"><input type="radio" checked={duplicateAction === "ignorer"} onChange={() => setDuplicateAction("ignorer")} /> Ignorer ce document</label>
                  <label className="inline-flex items-center gap-1.5"><input type="radio" checked={duplicateAction === "rattacher"} onChange={() => setDuplicateAction("rattacher")} /> Rattacher au document existant</label>
                  <label className="inline-flex items-center gap-1.5"><input type="radio" checked={duplicateAction === "creer_quand_meme"} onChange={() => setDuplicateAction("creer_quand_meme")} /> Créer quand même</label>
                </div>
              </div>
            )}

            {societes.length > 0 && (
              <div className="space-y-2 rounded-lg border border-slate-200 p-3">
                <label className="block">
                  <span className="mb-1 block text-xs font-medium text-slate-500">Société concernée</span>
                  <select className="field w-full" value={targetSociete} onChange={(e) => setTargetSociete(e.target.value)}>
                    {societes.map((nom) => (
                      <option key={nom} value={nom}>{nom}</option>
                    ))}
                  </select>
                </label>
                <label className="inline-flex items-center gap-2 text-sm text-slate-700">
                  <input type="checkbox" checked={sendToClient} onChange={(e) => setSendToClient(e.target.checked)} />
                  Envoyer directement dans l&apos;espace client de cette société
                </label>
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-500">Reclasser dans une autre catégorie</label>
              <select className="field" value={finalType} onChange={(e) => setFinalType(e.target.value)}>
                {Object.entries(TYPE_LABELS).map(([key, label]) => (
                  <option key={key} value={key}>{label}</option>
                ))}
              </select>
            </div>

            {(!duplicate || duplicateAction === "creer_quand_meme") && Object.keys(fields).length > 0 && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {Object.entries(fields).map(([key, value]) => (
                  <label key={key} className="block">
                    <span className="mb-1 block text-xs font-medium text-slate-500">{FIELD_LABELS[key] ?? key}</span>
                    <input
                      className="field w-full"
                      value={value}
                      onChange={(e) => setFields((f) => ({ ...f, [key]: e.target.value }))}
                    />
                  </label>
                ))}
              </div>
            )}
          </div>
        )}

        {step === "result" && result && (
          <div className="space-y-3">
            <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-emerald-800">
              <CheckCircle2 size={20} />
              <div>
                <p className="font-medium">Document classé automatiquement.</p>
                {result.societe && <p className="text-xs text-emerald-700">Société concernée : {result.societe}</p>}
              </div>
            </div>
          </div>
        )}
      </Modal>

      {confirmingClose && (
        <ConfirmCloseDialog
          onCancel={() => setConfirmingClose(false)}
          onConfirm={closeModal}
        />
      )}
    </div>
  );
}

/** Small portalled confirmation dialog (spec §6) — kept outside the main Modal so it always sits above it. */
function ConfirmCloseDialog({ onCancel, onConfirm }: { onCancel: () => void; onConfirm: () => void }) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onCancel]);

  return createPortal(
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-900/50 p-4" onClick={onCancel}>
      <div onClick={(e) => e.stopPropagation()} className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-popover">
        <h3 className="text-base font-semibold text-slate-900">Quitter l&apos;import ?</h3>
        <p className="mt-1.5 text-sm text-slate-500">Les informations non enregistrées seront perdues.</p>
        <div className="mt-4 flex justify-end gap-2">
          <button className="btn-secondary" onClick={onCancel}>Continuer l&apos;import</button>
          <button className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-rose-700" onClick={onConfirm}>Quitter</button>
        </div>
      </div>
    </div>,
    document.body
  );
}
