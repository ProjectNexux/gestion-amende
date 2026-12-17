import { DeliveryBadges } from "@/components/DeliveryBadges";
import { prisma } from "@/lib/prisma";
import { fmtMoneyCents, fmtDateTime, humanizeFileName } from "@/lib/utils";
import Link from "next/link";
import {
  AlertTriangle,
  CalendarClock,
  Clock,
  ClockAlert,
  Download,
  Eye,
  FileCheck2,
  FilePlus2,
  FileText,
  FileWarning,
  IdCard,
  Inbox,
  Mail,
  MoreHorizontal,
  Scale,
  ScanLine,
  Send,
  UserCheck,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { requireSociete, isAdminSession, getUserId } from "@/lib/auth";
import { loadCentre } from "@/lib/centre/load";
import { queueReport } from "@/lib/centre/diagnostic";
import { categoryLabel, getDocumentInbox } from "@/lib/document-inbox";
import { fineDeliveryStatus } from "@/lib/fine-delivery-status";
import { courrierTreatmentLabel, COURRIER_TREATMENT_FILTERS } from "@/lib/courrier-treatment";
import { parisDay, deadlineDays, documentMetrics, parseFrDate, outstandingAmounts, isFineOverdue } from "@/lib/dashboard-metrics";
import { getVisibleSocieteFilter } from "@/lib/org-scope";
import { Badge, documentTypeTone, type BadgeTone } from "@/components/ui/Badge";
import { DocumentViewerTrigger } from "@/components/DocumentViewerTrigger";
import { SectionCard } from "@/components/dashboard/SectionCard";
import { OverviewBlock, type OverviewStat } from "@/components/dashboard/OverviewBlock";
import { PriorityPanel, type PriorityItem } from "@/components/dashboard/PriorityPanel";
import { WeeklyActivityChart } from "@/components/dashboard/WeeklyActivityChart";
import { CategoryDonut, type CategorySlice } from "@/components/dashboard/CategoryDonut";
import { DeadlineList } from "@/components/dashboard/DeadlineList";
import { ActivityList, type ActivityEntry } from "@/components/dashboard/ActivityList";
import { EmptyState as DashboardEmptyState } from "@/components/dashboard/EmptyState";
import { HelpHint } from "@/components/ui/HelpHint";
import {
  getMiseEnDemeureData,
  getRetardPaiementData,
  resteAPayer,
  getImmatriculation,
} from "@/lib/courriers";

export const dynamic = "force-dynamic";

type Task = {
  typeLabel: string;
  label: string;
  societe: string;
  echeance: Date | null;
  statutTone: BadgeTone;
  traite: boolean;
  priority: "retard" | "designation" | "alerte" | null;
  action?: string;
  href: string;
};

const DEADLINE_ICONS: Record<string, LucideIcon> = {
  Contravention: FileWarning,
  "Mise en demeure": Scale,
  "Retard de paiement": ClockAlert,
};

export default async function DashboardPage({
  searchParams,
}: {
  searchParams?: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  await requireSociete();
  const today = parisDay(new Date());
  const isAdmin = await isAdminSession();
  const where = await getVisibleSocieteFilter();

  const resolvedSearchParams = searchParams ? await searchParams : {};
  const rawPeriod = Array.isArray(resolvedSearchParams.periode) ? resolvedSearchParams.periode[0] : resolvedSearchParams.periode;
  const periode = rawPeriod === "30" || rawPeriod === "365" ? rawPeriod : "7";

  const userId = await getUserId();
  const currentUser = userId ? await prisma.user.findUnique({ where: { id: userId }, select: { prenom: true } }) : null;
  // "Admin"/"Compte" are placeholder prénoms auto-assigned at first login (see ensureUserForSociete) —
  // treated as "no real prénom set" so we never greet someone by a fabricated name.
  const prenom = currentUser?.prenom && !["Admin", "Compte"].includes(currentUser.prenom) ? currentUser.prenom : null;

  // Garder les lectures du tableau de bord séquentielles pour limiter la pression sur le pool.
  const contraventions = await prisma.contravention.findMany({
    where,
    select: {
      id: true, conducteurId: true, numDossier: true, societe: true, natureInfraction: true, montantAmende: true,
      statutPaiement: true, statutDenonciation: true, dateLimitePaiement: true, dateInfraction: true,
      datePaiement: true, createdAt: true, updatedAt: true, transmissionClient: true, societesDestinataires: true,
    },
    orderBy: { createdAt: "desc" },
  });
  const inbox = await getDocumentInbox(where);
  const { rows, courriers } = inbox;
  const sinistresCount = await prisma.sinistre.count({ where });
  const recentScans = await prisma.emailScan.findMany({
    where: {...where,status:{not:"bundle_original"}},
    orderBy: { receivedAt: "desc" },
    take: 8,
    select: { fileName: true, societe: true, receivedAt: true, processedAt: true, status: true, courrierId: true, contraventionId: true },
  });

  // Use exactly the same document identities, history and safety checks as the work queue.
  const queue = isAdmin ? queueReport((await loadCentre(inbox)).rows, today) : null;
  const waiting = queue?.total ?? 0;

  const retardCourrierIds = courriers.filter((c) => c.type === "retard_paiement").map((c) => c.id);
  const paiementsReussis = retardCourrierIds.length
    ? await prisma.paiement.findMany({
        where: { linkedType: "retard_paiement", linkedId: { in: retardCourrierIds }, statut: "reussi" },
        orderBy: { updatedAt: "desc" },
        take: 10,
      })
    : [];

  const docs: Task[] = [];

  function actionAttendueContravention(c: (typeof contraventions)[number]): string {
    if (!c.conducteurId) return "Identifier le conducteur";
    if (!c.natureInfraction || !c.montantAmende) return "Compléter les informations manquantes";
    if (!fineDeliveryStatus(c).sent) return "Vérifier la transmission au client";
    if (c.statutPaiement !== "Payé") return "Effectuer ou confirmer le paiement";
    return "Classer le document";
  }

  for (const c of contraventions) {
    const traite = c.statutPaiement === "Payé";
    const infraction = parseFrDate(c.dateInfraction);
    const age = infraction ? -deadlineDays(infraction, today) : 0;
    const designation = !["Effectuée", "Non applicable"].includes(c.statutDenonciation ?? "") && age >= 30 && age < 45;
    const overdue = isFineOverdue(c, today);
    docs.push({
      typeLabel: "Contravention",
      label: c.natureInfraction ?? c.numDossier,
      societe: c.societe,
      echeance: parseFrDate(c.dateLimitePaiement),
      statutTone: overdue ? "danger" : "warning",
      traite,
      priority: overdue ? "retard" : designation ? "designation" : null,
      action: designation ? (overdue ? "Vérifier le retard et la désignation du conducteur" : "Vérifier la désignation du conducteur") : actionAttendueContravention(c),
      href: `/contraventions/${c.id}`,
    });
  }

  for (const item of courriers) {
    if (item.type === "mise_en_demeure") {
      const d = getMiseEnDemeureData(item.data);
      const statut = d.statut as string | undefined;
      const echeance = parseFrDate(d.echeance ?? null);
      const traite = statut === "Traité" || statut === "Archivé";
      const overdue = !!echeance && echeance.getTime() < today && !traite;
      docs.push({
        typeLabel: "Mise en demeure",
        label: d.motif ?? d.reference ?? d.expediteur ?? "Mise en demeure",
        societe: item.societe,
        echeance,
        statutTone: traite ? "success" : statut === "À traiter" || statut === "À vérifier" ? "warning" : "info",
        traite,
        priority: overdue ? "retard" : !traite && echeance && deadlineDays(echeance, today) <= 3 ? "alerte" : null,
        action: traite
          ? undefined
          : statut === "À vérifier" || (!d.motif && !d.reference)
            ? "Vérifier les informations extraites"
            : "Transmettre le document au client",
        href: `/courriers/mise-en-demeure/${item.id}`,
      });
    } else if (item.type === "retard_paiement") {
      const d = getRetardPaiementData(item.data);
      const reste = resteAPayer(d);
      const echeance = parseFrDate(d.dateEcheance ?? null);
      const traite = d.statutPaiement === "Payé" || d.statutPaiement === "Remboursé" || (d.montantDu != null && reste === 0);
      const overdue = !!echeance && echeance.getTime() < today && reste > 0;
      docs.push({
        typeLabel: "Retard de paiement",
        label: d.debiteur ?? d.reference ?? "Retard de paiement",
        societe: d.beneficiaire ?? item.societe,
        echeance,
        statutTone: traite ? "success" : d.statutPaiement === "Échec de paiement" ? "danger" : reste > 0 ? "warning" : "neutral",
        traite,
        priority: traite ? null : overdue ? "retard" : d.statutPaiement === "Échec de paiement" ? "alerte" : null,
        action: traite ? undefined : "Effectuer ou confirmer le paiement",
        href: `/courriers/retards-paiement/${item.id}`,
      });
    }
  }

  const totalDocuments = rows.length;
  const { thisMonth: docsThisMonth, visible, activity: weeklyActivity } = documentMetrics(rows, periode, today);
  const unsentCount = contraventions.filter(c => !fineDeliveryStatus(c).sent).length;
  const { count: dossiersNonSoldes, cents } = outstandingAmounts(contraventions,
    courriers.filter(c => c.type === "retard_paiement").map(c => {
      const data = getRetardPaiementData(c.data);
      return { status: data.statutPaiement, cents: resteAPayer(data) };
    }));
  const statuses = COURRIER_TREATMENT_FILTERS.slice(1).map(({ label, value }) => ({
    label, href: "/courriers?traitement=" + value, value: rows.filter(row => row.status === value).length,
  }));
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(row.category, (counts.get(row.category) ?? 0) + 1);
  const categories: CategorySlice[] = [...counts].sort((a, b) => b[1] - a[1]).map(([key, value], i) => ({
    label: categoryLabel(key), href: "/courriers?categorie=" + encodeURIComponent(key), value,
    color: "hsl(" + ((240 + i * 137) % 360) + " 64% 49%)",
  }));

  const ECHEANCE_PROCHE_JOURS = 30;
  const byDeadline = (a: Task, b: Task) => (a.echeance?.getTime() ?? Infinity) - (b.echeance?.getTime() ?? Infinity);
  const deadlines = docs.filter(d => d.echeance && !d.traite).sort(byDeadline).map(d => ({
    icon: DEADLINE_ICONS[d.typeLabel] ?? Clock, title: d.typeLabel,
    subtitle: d.label + " — " + d.societe, date: d.echeance!, href: d.href,
  }));
  const futureDeadlines = deadlines.filter(d => deadlineDays(d.date, today) >= 0 && deadlineDays(d.date, today) <= ECHEANCE_PROCHE_JOURS);
  const echeanceProcheCount = futureDeadlines.length;

  // ---- Activité récente ----
  const activity: ActivityEntry[] = [];
  for (const scan of recentScans) {
    const href = scan.contraventionId ? `/contraventions/${scan.contraventionId}` : scan.courrierId ? `/courriers/${scan.courrierId}` : "/admin/scans?filter=all";
    activity.push({
      href,
      icon: ScanLine,
      tone: "brand",
      label: humanizeFileName(scan.fileName),
      meta: scan.fileName,
      societe: scan.societe,
      date: scan.receivedAt,
    });
    if (scan.processedAt && (scan.status === "analyzed" || scan.status === "created")) {
      activity.push({
        href,
        icon: FileCheck2,
        tone: "success",
        label: `${humanizeFileName(scan.fileName)} — traité`,
        meta: scan.fileName,
        societe: scan.societe,
        date: scan.processedAt,
      });
    }
  }
  for (const c of contraventions) {
    if (c.conducteurId) {
      activity.push({ icon: UserCheck, tone: "brand", label: "Conducteur associé", meta: c.numDossier, date: c.createdAt });
    }
    if (c.statutPaiement === "Payé") {
      activity.push({ icon: Wallet, tone: "violet", label: "Paiement enregistré", meta: c.numDossier, date: parseFrDate(c.datePaiement) ?? c.updatedAt });
    }
  }
  for (const item of courriers) {
    if (item.type === "certificat_immatriculation") {
      activity.push({ icon: IdCard, tone: "brand", label: "Certificat ajouté", meta: getImmatriculation(item.data) || item.fileName, date: item.receivedAt });
      continue;
    }
    const labelByType: Record<string, string> = {
      mise_en_demeure: "Mise en demeure reçue",
      retard_paiement: "Retard de paiement ajouté",
      pub: "Document classé Pub",
    };
    activity.push({ icon: Mail, tone: "brand", label: labelByType[item.type] ?? "Nouveau courrier reçu", meta: item.fileName, date: item.receivedAt });
    if (item.type === "mise_en_demeure") {
      const d = getMiseEnDemeureData(item.data);
      const statut = d.statut as string | undefined;
      if ((statut === "Traité" || statut === "Archivé") && item.updatedAt.getTime() !== item.createdAt.getTime()) {
        activity.push({ icon: FileCheck2, tone: "success", label: "Statut modifié — Mise en demeure traitée", meta: d.motif ?? item.fileName, date: item.updatedAt });
      }
    }
  }
  for (const p of paiementsReussis) {
    activity.push({ icon: Wallet, tone: "violet", label: "Paiement enregistré", meta: `${fmtMoneyCents(p.montant)} — ${p.societe}`, date: p.updatedAt });
  }
  activity.sort((a, b) => b.date.getTime() - a.date.getTime());
  const recentActivity = activity.slice(0, 7);

  const derniersDocuments = rows.slice(0, 8).map(row => ({
    delivery: row.delivery, id: row.kind + row.id, typeLabel: row.kind === "pv" ? "Contravention" : row.title,
    label: row.fileName, societe: row.societe, date: row.receivedAt, href: row.detailHref,
    statutLabel: courrierTreatmentLabel(row.status),
    statutTone: (row.status === "traite" ? "success" : row.status === "partiel" ? "info" : "warning") as BadgeTone,
    viewer: { fileUrl: row.fileUrl, downloadUrl: row.fileUrl + "?download=1", fileName: row.fileName, fileMime: row.fileMime },
  }));

  const priorities = (group: NonNullable<Task["priority"]>): PriorityItem[] => docs.filter(d => d.priority === group).sort(byDeadline)
    .map((d) => {
      const overdue = group === "retard" && !!d.echeance && d.echeance.getTime() < today;
      return {
        icon: DEADLINE_ICONS[d.typeLabel] ?? AlertTriangle,
        tone: d.statutTone === "danger" || overdue ? "danger" : "warning",
        title: d.typeLabel,
        subtitle: d.label,
        societe: d.societe,
        action: d.action,
        meta: d.echeance
          ? overdue
            ? `En retard de ${-deadlineDays(d.echeance, today)} j`
            : (group === "designation" ? "Paiement · " : "") + d.echeance.toLocaleDateString("fr-FR", { timeZone: "UTC", day: "2-digit", month: "short" })
          : undefined,
        href: d.href ?? "/courriers",
      };
    });

  const priorityItems = priorities("retard");
  const designations = priorities("designation");
  const alerts = priorities("alerte");
  const lateCount = priorityItems.length;
  function panel(key: string, anchor: string, count: number, limit: number) {
    const expanded = resolvedSearchParams.liste === key;
    const params = new URLSearchParams({ periode });
    if (!expanded) params.set("liste", key);
    return {
      end: expanded ? count : limit,
      toggle: count > limit ? {
        href: "/?" + params + "#" + anchor,
        label: expanded ? "Réduire" : "Tout voir (" + count + ")",
      } : undefined,
    };
  }
  const urgent = panel("urgences", "a-traiter-aujourdhui", lateCount, 3);
  const watch = panel("designations", "designations", designations.length, 3);
  const warning = panel("alertes", "alertes", alerts.length, 3);
  const upcoming = panel("echeances", "prochaines-echeances", futureDeadlines.length, 6);
  const overviewStats: OverviewStat[] = [
    { icon: ClockAlert, tone: "danger", value: lateCount, label: "Échéances dépassées",
      hint: "Dossiers en retard", href: lateCount ? "#a-traiter-aujourdhui" : undefined },
    { icon: UserCheck, tone: "warning", value: designations.length, label: "Désignations à surveiller",
      hint: "Hors retards", href: designations.length ? "#designations" : undefined,
      title: "Infractions de 30 à 44 jours dont la désignation reste à vérifier. Les retards figurent déjà dans la première liste." },
    ...(queue ? [
      { icon: Send, tone: "brand" as const, value: queue.ready, label: "Prêts à transmettre", hint: "Validation requise", href: "/admin/traitement/pret" },
      { icon: Inbox, tone: "brand" as const, value: queue.received, label: "Reçus aujourd’hui", hint: "Encore à traiter", href: "/admin/scans?periode=jour" },
      { icon: Clock, tone: "violet" as const, value: queue.previous, label: "Jours précédents", hint: "Encore à traiter", href: "/admin/scans?periode=avant" },
    ] : []),
  ];
  const priorityPhrase = "Votre journée";

  const STATUT_HINTS: Record<string, string> = {
    "Traité": "Ce document a été entièrement traité.",
    "Partiellement traité": "Le traitement de ce document est en cours.",
    "Non traité": "Le traitement reste à effectuer.",
  };

  return (
    <div className="min-w-0 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-slate-500">{prenom ? `Bonjour ${prenom},` : "Bonjour,"}</p>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">{priorityPhrase}</h1>
            <HelpHint text="Les retards et les désignations sont séparés. Les deux périodes couvrent les scans en attente, heure de Paris. Les prêts à transmettre sont déjà inclus dans ces périodes." guideHref="/aide/comprendre-le-tableau-de-bord" />
          </div>
        </div>
        {isAdmin && <div className="flex flex-wrap items-center gap-2">
          {waiting > 0 && <Link href="/admin/scans?diagnostic=1" className="btn-secondary">Diagnostic IA</Link>}
          <Link href="/admin/scans" className="btn-primary"><Inbox size={17} />À traiter ({waiting})</Link>
        </div>}
      </div>
      <OverviewBlock stats={overviewStats} />
      {alerts.length > 0 && <div id="alertes" className="scroll-mt-24">
        <PriorityPanel items={alerts.slice(0,warning.end)} toggle={warning.toggle} title="Échéances sous trois jours et échecs de paiement" totalCount={alerts.length} />
      </div>}
      {lateCount > 0 && <div id="a-traiter-aujourdhui" className="scroll-mt-24">
        <PriorityPanel items={priorityItems.slice(0, urgent.end)} toggle={urgent.toggle} title="Échéances dépassées" totalCount={lateCount} />
      </div>}
      {designations.length > 0 && <div id="designations" className="scroll-mt-24">
        <PriorityPanel items={designations.slice(0,watch.end)} toggle={watch.toggle} title="Désignations à surveiller" totalCount={designations.length} />
      </div>}
      <div className="grid min-w-0 grid-cols-1 items-start gap-6 xl:grid-cols-3">
        <div className="min-w-0 space-y-5 xl:col-span-2">
          <nav aria-label="Autres indicateurs" className="flex flex-wrap gap-x-5 gap-y-2 text-sm font-medium text-brand-700">
            <Link className="hover:underline" href="/courriers">Tous les courriers ({totalDocuments}) · +{docsThisMonth} ce mois</Link>
            <Link className="hover:underline" href="/contraventions?view=a_envoyer">Contraventions non transmises ({unsentCount})</Link>
            <a className="hover:underline" href="#prochaines-echeances">Échéances à 30 jours ({echeanceProcheCount})</a>
          </nav>

          <SectionCard
            title="Activité documentaire"
            description={periode === "365" ? "Sur les 12 derniers mois" : `Sur les ${periode} derniers jours`}
            tint="muted"
          >
            <div className="mb-2 flex items-center justify-end gap-1">
              {([
                { key: "7", label: "7 jours" },
                { key: "30", label: "30 jours" },
                { key: "365", label: "12 mois" },
              ] as const).map((opt) => (
                <Link
                  key={opt.key}
                  href={opt.key === "7" ? "/" : `/?periode=${opt.key}`}
                  className={`inline-flex min-h-11 items-center rounded-md px-2.5 py-1 text-[11.5px] font-semibold transition ${
                    periode === opt.key ? "bg-brand-600 text-white" : "text-slate-500 hover:bg-slate-100"
                  }`}
                >
                  {opt.label}
                </Link>
              ))}
            </div>
            <WeeklyActivityChart data={weeklyActivity} visibleCount={visible} />
          </SectionCard>

          <SectionCard title="Documents récents" action={{ label: "Voir tous les documents", href: "/courriers" }} bodyClassName="p-0 pt-0">
            <div className="min-w-0 max-w-full overflow-x-auto">
              <table className="ca-records w-full whitespace-nowrap text-[13px]">
                <thead className="table-head">
                  <tr>
                    <th className="p-3 pl-5 text-left">Document</th>
                    <th className="p-3 text-left">Catégorie</th>
                    <th className="p-3 text-left">Société</th>
                    <th className="p-3 text-left">Date de réception</th>
                    <th className="p-3 text-left">Statut</th>
                    <th className="p-3 pr-5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {derniersDocuments.map((d) => (
                    <tr key={d.id} className="transition-colors duration-100 hover:bg-blue-50/40">
                      <td data-label="Document" data-heading="" className="p-3 pl-5">
                        {d.href ? (
                          <Link href={d.href} title={d.label} className="block max-w-[220px] truncate font-medium text-slate-800 hover:underline">{d.label}</Link>
                        ) : (
                          <span title={d.label} className="block max-w-[220px] truncate font-medium text-slate-800">{d.label}</span>
                        )}
                      </td>
                      <td data-label="Catégorie" className="p-3">
                        <Badge tone={documentTypeTone(d.typeLabel)}>{d.typeLabel}</Badge>
                      </td>
                      <td data-label="Société" className="p-3 text-slate-600">{d.societe}</td>
                      <td data-label="Date de réception" className="p-3 whitespace-nowrap text-slate-600">{fmtDateTime(d.date)}</td>
                      <td data-label="Statut" className="p-3">
                        <Badge tone={d.statutTone} title={STATUT_HINTS[d.statutLabel]}>{d.statutLabel}</Badge>
                        {isAdmin && <div className="mt-1 max-w-[190px] whitespace-normal"><DeliveryBadges status={d.delivery} /></div>}
                      </td>
                      <td data-label="Action" data-actions="" className="p-3 pr-5 text-right">
                        <div className="flex items-center justify-end gap-1">
                          {d.viewer && (
                            <DocumentViewerTrigger
                              fileUrl={d.viewer.fileUrl}
                              downloadUrl={d.viewer.downloadUrl}
                              fileName={d.viewer.fileName}
                              fileMime={d.viewer.fileMime}
                              title="Visualiser"
                              className="grid h-7 w-7 place-items-center rounded-md text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                            >
                              <Eye size={15} />
                            </DocumentViewerTrigger>
                          )}
                          {d.viewer && (
                            <a
                              href={d.viewer.downloadUrl}
                              title="Télécharger"
                              className="grid h-7 w-7 place-items-center rounded-md text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                            >
                              <Download size={15} />
                            </a>
                          )}
                          {d.href && (
                            <details className="group relative inline-block text-left">
                              <summary className="grid h-7 w-7 cursor-pointer list-none place-items-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 [&::-webkit-details-marker]:hidden">
                                <MoreHorizontal size={16} />
                              </summary>
                              <div className="absolute right-0 z-10 mt-1 w-40 rounded-lg border border-slate-200 bg-white py-1 shadow-card-hover">
                                <Link href={d.href} className="block px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50">Ouvrir le dossier</Link>
                              </div>
                            </details>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {derniersDocuments.length === 0 && (
                    <tr>
                      <td colSpan={6}>
                        <DashboardEmptyState
                          icon={FilePlus2}
                          title="Aucun document pour le moment"
                          description="Scannez votre première contravention pour voir apparaître les documents ici."
                        />
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </SectionCard>
        </div>

        <div className="min-w-0 space-y-5 xl:col-span-1">
          <SectionCard title="Répartition des documents">
            <CategoryDonut segments={categories} total={totalDocuments} />
            <div className="mt-3 border-t pt-2">
              {statuses.map(status => (
                <Link key={status.href} href={status.href} className="flex justify-between px-2 py-2 text-sm hover:underline">
                  <span>{status.label}</span><strong>{status.value}</strong>
                </Link>
              ))}
            </div>
            {isAdmin && <div className="mt-3 border-t px-2 pt-3 text-sm">
              <h3 className="font-semibold">Transmission et portail</h3>
              <p className="my-1 text-xs text-slate-500">Un document transmis peut ensuite être masqué.</p>
              {[
                ["Transmis", "transmission=oui", rows.filter(r => r.delivery.sent).length],
                ["Non transmis", "transmission=non", rows.filter(r => !r.delivery.sent).length],
                ["Portail visible", "portail=visible", rows.filter(r => r.delivery.visible).length],
                ["Portail masqué", "portail=masque", rows.filter(r => !r.delivery.visible).length],
                ["Transmis puis masqués", "transmission=oui&portail=masque", rows.filter(r => r.delivery.sent && !r.delivery.visible).length],
                ["Visibles sans transmission", "transmission=non&portail=visible", rows.filter(r => !r.delivery.sent && r.delivery.visible).length],
              ].map(([label, query, count]) => <Link key={query} href={"/courriers?" + query} className="flex justify-between gap-2 py-2 hover:underline"><span>{label}</span><strong>{count}</strong></Link>)}
            </div>}
            <Link href="/courriers/sinistres" className="mt-3 flex justify-between border-t px-2 pt-3 text-sm hover:underline">
              <span>Dossiers de sinistre</span><strong>{sinistresCount}</strong>
            </Link>
            <div
              className="mt-3 flex items-center justify-between rounded-lg bg-sand-100 px-3 py-2 text-[12.5px]"
              title={`Contraventions et retards de paiement avec un solde positif connu${dossiersNonSoldes > 0 ? ` (${dossiersNonSoldes} dossier${dossiersNonSoldes > 1 ? "s" : ""})` : ""}`}
            >
              <span className="font-medium text-sand-600">Solde connu ({dossiersNonSoldes})</span>
              <span className="font-bold text-sand-600">{fmtMoneyCents(cents)}</span>
            </div>
          </SectionCard>

          <SectionCard id="prochaines-echeances" title={"Prochaines échéances (" + echeanceProcheCount + ")"} action={upcoming.toggle}>
            <DeadlineList today={today} items={futureDeadlines.slice(0, upcoming.end)} />
          </SectionCard>

          <SectionCard title="Activité récente">
            <ActivityList items={recentActivity} />
          </SectionCard>
        </div>
      </div>
    </div>
  );
}

