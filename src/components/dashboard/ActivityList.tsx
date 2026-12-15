import Link from "next/link";
import { Clock, type LucideIcon } from "lucide-react";
import { EmptyState } from "@/components/dashboard/EmptyState";
import { cn } from "@/lib/utils";

export type ActivityTone = "brand" | "success" | "warning" | "violet" | "neutral";

const dotClasses: Record<ActivityTone, string> = {
  brand: "bg-brand-500",
  success: "bg-success-500",
  warning: "bg-warning-500",
  violet: "bg-sand-500",
  neutral: "bg-slate-400",
};

const toneClasses: Record<ActivityTone, string> = {
  brand: "bg-brand-50 text-brand-700",
  success: "bg-success-50 text-success-600",
  warning: "bg-warning-50 text-warning-600",
  violet: "bg-sand-100 text-sand-600",
  neutral: "bg-slate-100 text-slate-500",
};

export type ActivityEntry = {
  icon: LucideIcon;
  label: string;
  href?: string;
  meta: string;
  /** Société concernée, affichée en petit à côté du nom de fichier d'origine. */
  societe?: string;
  date: Date;
  tone?: ActivityTone;
};

/** Presentational-only relative time label ("il y a 2h", "hier", "il y a 5j") — purely a display
 * format derived from the real timestamp already passed in, no new data. */
function relativeTime(date: Date): string {
  const diffMs = Date.now() - date.getTime();
  const diffMin = Math.round(diffMs / 60000);
  if (diffMin < 1) return "à l'instant";
  if (diffMin < 60) return `il y a ${diffMin} min`;
  const diffH = Math.round(diffMin / 60);
  if (diffH < 24) return `il y a ${diffH}h`;
  const diffDays = Math.round(diffH / 24);
  if (diffDays === 1) return "hier";
  if (diffDays < 7) return `il y a ${diffDays}j`;
  return date.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" });
}

/** Reverse-chronological timeline mixing activity from any module (scans, paiements, courriers...). */
export function ActivityList({ items }: { items: ActivityEntry[] }) {
  if (items.length === 0) {
    return <EmptyState icon={Clock} title="Aucune activité récente" description="Les événements de toute l'application apparaîtront ici." />;
  }
  return (
    <div className="relative">
      <div className="absolute bottom-2 left-[15px] top-2 w-px bg-slate-100" />
      <div className="space-y-4">
        {items.map((entry, i) => (
          <div key={i} className="relative flex items-start gap-3">
            <div className={cn("relative z-10 mt-0.5 grid h-[30px] w-[30px] shrink-0 place-items-center rounded-full ring-4 ring-white", toneClasses[entry.tone ?? "neutral"])}>
              <entry.icon size={13} strokeWidth={2} />
            </div>
            <div className="min-w-0 flex-1 pt-1">
              <div className="flex items-center gap-1.5 text-[13px] font-semibold text-slate-700">
                <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", dotClasses[entry.tone ?? "neutral"])} />
                {entry.href ? <Link href={entry.href} className="inline-flex min-h-11 min-w-0 items-center rounded-md text-brand-700 underline decoration-brand-200 underline-offset-2 hover:decoration-brand-700 [overflow-wrap:anywhere]">{entry.label}</Link> : entry.label}
              </div>
              <div className="truncate pl-3 text-[12px] text-slate-500">
                {entry.meta}
                {entry.societe && <span className="text-slate-400"> · {entry.societe}</span>}
              </div>
            </div>
            <div className="shrink-0 whitespace-nowrap pt-1 text-right text-[11px] text-slate-400" title={entry.date.toLocaleString("fr-FR")}>
              {relativeTime(entry.date)}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
