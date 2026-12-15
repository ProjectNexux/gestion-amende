import { fineDeliveryStatus, formatFineDeliveryDate } from "@/lib/fine-delivery-status";
import Link from "next/link";
import { ArrowRight, UserRound } from "lucide-react";
import { Badge, statusTone } from "@/components/ui/Badge";
import { fmtMoney } from "@/lib/utils";

type Fine = {
  transmissionClient?: unknown; societesDestinataires?: string[]; visibleClient?: boolean;
  id: string; numDossier: string; societe?: string; numAvis?: string | null;
  dateInfraction?: string | null; heureInfraction?: string | null; dateReceptionAvis?: string | null;
  natureInfraction?: string | null; lieuInfraction?: string | null; montantAmende?: number | null;
  dateLimitePaiement?: string | null; immatriculationOcr?: string | null;
  statutDenonciation?: string | null; statutPaiement?: string | null;
  vehicule?: { immatriculation: string } | null;
  conducteur?: { id: string; prenom: string; nom: string } | null;
};

/** Compact summary, with all original fields and secondary actions available on demand. */
export function FineListCard({ fine, href, client = false, actions }: { fine: Fine; href: string; client?: boolean; actions?: React.ReactNode }) {
  const delivery = fineDeliveryStatus(fine);
  const driver = fine.conducteur ? `${fine.conducteur.prenom} ${fine.conducteur.nom}` : "À renseigner";
  const plate = fine.vehicule?.immatriculation || fine.immatriculationOcr || "Plaque à vérifier";
  return <article aria-label={`Dossier ${fine.numDossier}${!client && fine.societe ? ` — ${fine.societe}` : ""}`} className="flex min-w-0 flex-col rounded-xl border border-slate-200 bg-white px-4 pt-3 shadow-sm transition-colors hover:border-brand-300">
    <header className="flex min-w-0 items-start justify-between gap-3">
      <div className="min-w-0"><h2><Link href={href} className={`inline-flex min-h-11 max-w-full items-center rounded-md text-sm font-semibold [overflow-wrap:anywhere] hover:underline ${client ? "text-teal-700" : "text-brand-700"}`}>{fine.numDossier}</Link></h2>{!client && fine.societe && <p className="-mt-1 pb-1 text-xs font-medium text-slate-500 [overflow-wrap:anywhere]">{fine.societe}</p>}</div>
      <p className="shrink-0 pt-2 text-base font-semibold tabular-nums text-slate-900"><span className="sr-only">Montant : </span>{fmtMoney(fine.montantAmende)}</p>
    </header>
    {!client && <p className={`mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] font-medium ${delivery.sent ? "text-emerald-700" : "text-amber-700"}`}><span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${delivery.sent ? "bg-emerald-500" : "bg-amber-500"}`} />{delivery.sent ? "Déjà envoyée" : "À envoyer"}{delivery.sentAt && <time dateTime={delivery.sentAt}>· {formatFineDeliveryDate(delivery.sentAt)}</time>}{delivery.sent && fine.visibleClient === false && <span>· Masquée au client</span>}</p>}
    <p className="mt-2 line-clamp-2 text-[13px] leading-5 text-slate-700 [overflow-wrap:anywhere]">{fine.natureInfraction || "Nature de l’infraction à vérifier"}</p>
    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500"><span className="rounded-md bg-slate-100 px-2 py-1 font-mono font-medium text-slate-700 [overflow-wrap:anywhere]">{plate}</span><span>Infraction : {fine.dateInfraction || "À vérifier"}</span>{fine.dateLimitePaiement && <span>Échéance : {fine.dateLimitePaiement}</span>}</div>
    <div className="mt-1 flex flex-wrap items-center justify-between gap-x-2"><Link href={href} aria-label={`Ouvrir le dossier ${fine.numDossier}${!client && fine.societe ? ` de ${fine.societe}` : ""}`} className={`inline-flex min-h-11 items-center gap-1.5 rounded-md text-xs font-semibold hover:underline ${client ? "text-teal-700" : "text-brand-700"}`}>Ouvrir le dossier <ArrowRight size={14} /></Link>{client && <Link href={`${href}#conducteur`} className="inline-flex min-h-11 items-center gap-1 rounded-md text-xs font-medium text-teal-700 hover:underline"><UserRound size={14} />{fine.conducteur ? "Modifier le conducteur" : "Renseigner le conducteur"}</Link>}</div>
    <details className="group border-t border-slate-100">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-md text-xs font-medium text-slate-500 transition-colors hover:text-slate-900 [&::-webkit-details-marker]:hidden">Détails et actions <span aria-hidden="true" className="transition-transform group-open:rotate-180">⌄</span></summary>
      <div className="space-y-3 pb-4">
        <p className="text-sm leading-relaxed text-slate-700 [overflow-wrap:anywhere]"><span className="mb-1 block text-xs text-slate-500">Nature complète de l’infraction</span>{fine.natureInfraction || "Non renseignée"}</p>
        <dl className="grid min-w-0 grid-cols-2 gap-x-3 gap-y-3 text-sm">
          <Info label="Numéro d’avis">{fine.numAvis || "Non renseigné"}</Info><Info label="Immatriculation">{plate}</Info><Info label="Date d’infraction">{fine.dateInfraction || "Non renseignée"}{fine.heureInfraction && <span className="block text-slate-500">à {fine.heureInfraction}</span>}</Info><Info label="Date limite de paiement">{fine.dateLimitePaiement || "Non renseignée"}</Info><Info label="Réception de l’avis">{fine.dateReceptionAvis || "Non renseignée"}</Info><Info label="Conducteur">{driver}</Info><Info label="Lieu de l’infraction" full>{fine.lieuInfraction || "Non renseigné"}</Info>
        </dl>
        <div className="flex flex-wrap gap-3"><div><p className="mb-1 text-xs text-slate-500">Dénonciation</p><Badge tone={statusTone(fine.statutDenonciation)}>{fine.statutDenonciation || "Non renseignée"}</Badge></div><div><p className="mb-1 text-xs text-slate-500">Paiement</p><Badge tone={statusTone(fine.statutPaiement)}>{fine.statutPaiement || "Non renseigné"}</Badge></div></div>
        {!client && <div className="rounded-lg bg-slate-50 p-3 text-xs leading-relaxed text-slate-600"><p>{delivery.sent ? delivery.sentAt ? `Dernière transmission : ${formatFineDeliveryDate(delivery.sentAt)} (heure de Paris)` : "Date de transmission non enregistrée (ancien dossier)" : "Aucune transmission enregistrée"}</p>{delivery.targets.length > 0 && <p className="[overflow-wrap:anywhere]">À : {delivery.targets.join(", ")}</p>}<p>La transmission correspond à la mise à disposition dans le portail, indépendamment du mail.</p></div>}
        {!client && actions}
      </div>
    </details>
  </article>;
}
function Info({ label, children, full }: { label: string; children: React.ReactNode; full?: boolean }) {
  return <div className={`min-w-0 ${full ? "col-span-2" : ""}`}><dt className="mb-1 text-xs text-slate-500">{label}</dt><dd className="whitespace-normal text-sm leading-relaxed text-slate-800 [overflow-wrap:anywhere]">{children}</dd></div>;
}
