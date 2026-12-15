"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Car,
  FolderOpen,
  Users,
  FileWarning,
  LayoutGrid,
  Download,
  LogOut,
  BookOpenText,
  ShieldCheck,
  Mail,
  Inbox,
  Scale,
  ClockAlert,
  ReceiptEuro,
  Flame,
  Landmark,
  IdCard,
  Megaphone,
  Building2,
  MailOpen,
  LifeBuoy,
  Layers,
  Send,
  PanelLeftClose,
  PanelLeftOpen,
  X,
} from "lucide-react";

/**
 * Admin navigation (refonte "Nouvelle interface documentaire", 2026-09-24).
 *
 * Flat, activity-grouped structure with non-clickable section headers. Every entry links to a
 * real, existing route — no placeholder destinations. `adminOnly` hides organisation/help entries
 * for plain member sessions, matching the previous access gating.
 */
type NavItem = {
  href: string;
  label: string;
  icon: React.ReactNode;
  match: (pathname: string) => boolean;
  adminOnly?: boolean;
};

type NavSection = {
  label: string;
  items: NavItem[];
};

const ICON = { size: 18, strokeWidth: 1.75 } as const;

const NAV_SECTIONS: NavSection[] = [
  {
    label: "Traitement documentaire",
    items: [
      { href: "/", label: "Vue d'ensemble", icon: <LayoutGrid {...ICON} />, match: (p) => p === "/" },
      { href: "/admin/scans", label: "Documents reçus", icon: <Inbox {...ICON} />, match: (p) => p.startsWith("/admin/scans") },
      { href: "/courriers/a-transmettre", label: "Dossiers à transmettre", icon: <Send {...ICON} />, match: (p) => p.startsWith("/courriers/a-transmettre") },
      { href: "/courriers", label: "Tous les courriers", icon: <Mail {...ICON} />, match: (p) => p === "/courriers" || p.startsWith("/courriers/traitement") },
    ],
  },
  {
    label: "Dossiers",
    items: [
      { href: "/contraventions", label: "Contraventions", icon: <FileWarning {...ICON} />, match: (p) => p.startsWith("/contraventions") && !p.startsWith("/contraventions/scan") },
      { href: "/courriers/mise-en-demeure", label: "Mises en demeure", icon: <Scale {...ICON} />, match: (p) => p.startsWith("/courriers/mise-en-demeure") },
      { href: "/courriers/urssaf", label: "URSSAF", icon: <Building2 {...ICON} />, match: (p) => p.startsWith("/courriers/urssaf") },
      { href: "/courriers/retards-paiement", label: "Retards de paiement", icon: <ClockAlert {...ICON} />, match: (p) => p.startsWith("/courriers/retards-paiement") },
      { href: "/courriers/certificats-immatriculation", label: "Certificats d'immatriculation", icon: <IdCard {...ICON} />, match: (p) => p.startsWith("/courriers/certificats-immatriculation") },
      { href: "/courriers/sinistres", label: "Sinistres", icon: <Flame {...ICON} />, match: (p) => p.startsWith("/courriers/sinistres") },
      { href: "/courriers/pub", label: "Publicités", icon: <Megaphone {...ICON} />, match: (p) => p.startsWith("/courriers/pub") },
      { href: "/courriers/clients", label: "Reçus des clients", icon: <MailOpen {...ICON} />, match: (p) => p.startsWith("/courriers/clients") },
      { href: "/guide-infractions", label: "Guide des infractions", icon: <BookOpenText {...ICON} />, match: (p) => p.startsWith("/guide-infractions") },
    ],
  },
  {
    label: "Organisation",
    items: [
      { href: "/admin/clients", label: "Clients", icon: <Building2 {...ICON} />, match: (p) => p.startsWith("/admin/clients"), adminOnly: true },
      { href: "/conducteurs", label: "Conducteurs", icon: <Users {...ICON} />, match: (p) => p.startsWith("/conducteurs") },
      { href: "/vehicules", label: "Véhicules", icon: <Car {...ICON} />, match: (p) => p.startsWith("/vehicules") },
      { href: "/organisation", label: "Mon organisation", icon: <Layers {...ICON} />, match: (p) => p.startsWith("/organisation"), adminOnly: true },
    ],
  },
  {
    label: "Outils",
    items: [
      { href: "/aide", label: "Aide et assistance", icon: <LifeBuoy {...ICON} />, match: (p) => p.startsWith("/aide"), adminOnly: true },
    ],
  },
];

const ACCOUNTING_SECTIONS: NavSection[] = [{
  label: "Comptabilité",
  items: [
    { href: "/comptabilite", label: "Vue d’ensemble", icon: <LayoutGrid {...ICON} />, match: (p) => p === "/comptabilite" },
    { href: "/comptabilite/factures", label: "Factures", icon: <ReceiptEuro {...ICON} />, match: (p) => p.startsWith("/comptabilite/factures") },
    { href: "/comptabilite/impots", label: "Impôts", icon: <Landmark {...ICON} />, match: (p) => p.startsWith("/comptabilite/impots") },
    { href: "/comptabilite/documents-clients", label: "Documents clients", icon: <FolderOpen {...ICON} />, match: (p) => p.startsWith("/comptabilite/documents-clients") },
  ],
}];

export function Sidebar({
  societe,
  admin = false,
  collapsed,
  onToggleCollapsed,
  mobileOpen,
  onCloseMobile,
}: {
  societe: string | null;
  admin?: boolean;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}) {
  const pathname = usePathname();

  const accounting = pathname === "/comptabilite" || pathname.startsWith("/comptabilite/");
  const sections = (accounting ? ACCOUNTING_SECTIONS : NAV_SECTIONS).map((section) => ({
    ...section,
    items: section.items.filter((item) => (admin || !item.adminOnly)),
  })).filter((section) => section.items.length > 0);

  return (
    <>
      {/* Mobile backdrop */}
      {mobileOpen && (
        <button
          type="button"
          aria-label="Fermer le menu"
          onClick={onCloseMobile}
          className="fixed inset-0 z-[75] bg-navy-950/50 backdrop-blur-sm lg:hidden"
        />
      )}

      <aside
        aria-label="Navigation principale"
        onKeyDown={(event) => { if (event.key === "Escape") onCloseMobile(); }}
        className={[
          "fixed inset-y-0 left-0 z-[80] flex flex-col border-r border-white/10 bg-navy-950 text-slate-200",
          collapsed ? "w-[252px] lg:w-[64px]" : "w-[252px]",
          mobileOpen ? "translate-x-0" : "max-lg:invisible max-lg:-translate-x-full",
        ].join(" ")}
      >
        {/* Brand + collapse control */}
        <div className={`flex h-[72px] shrink-0 items-center gap-2.5 border-b border-white/10 ${collapsed ? "justify-center px-2" : "px-4"}`}>
          <Link href="/" aria-label="Accueil AdminOptimove" className={`${collapsed ? "hidden" : "flex"} min-w-0 flex-1 items-center gap-2.5`}>
            <div className={`grid shrink-0 place-items-center bg-brand-600 text-white shadow-[0_0_0_1px_rgba(255,255,255,0.08)] ${collapsed ? "h-8 w-8 rounded-lg" : "h-9 w-9 rounded-xl"}`}>
              <ShieldCheck size={18} strokeWidth={2} />
            </div>
            {!collapsed && (
              <div className="min-w-0">
                <div className="truncate text-[14.5px] font-semibold leading-tight text-white">AdminOptimove</div>
                <div className="truncate text-[11px] leading-tight text-slate-400">Gestion documentaire</div>
              </div>
            )}
          </Link>
          {/* Desktop collapse toggle */}
          <button
            type="button"
            onClick={onToggleCollapsed}
            aria-label={collapsed ? "Déployer le menu" : "Réduire le menu"}
            title={collapsed ? "Déployer le menu" : "Réduire le menu"}
            className="hidden shrink-0 place-items-center rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-white/10 hover:text-white lg:grid"
          >
            {collapsed ? <PanelLeftOpen size={18} strokeWidth={1.75} /> : <PanelLeftClose size={18} strokeWidth={1.75} />}
          </button>
          {/* Touch drawer close */}
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Fermer le menu"
            className="grid shrink-0 place-items-center rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-white/10 hover:text-white lg:hidden"
          >
            <X size={18} strokeWidth={1.75} />
          </button>
        </div>

        <nav className="flex-1 space-y-4 overflow-y-auto px-2.5 py-3 text-sm scrollbar-thin">
          <div className={`grid gap-1 rounded-xl bg-white/[0.05] p-1 ${collapsed ? "grid-cols-1" : "grid-cols-2"}`}>
            {[
              { href: "/", label: "Admin", icon: ShieldCheck, active: !accounting },
              { href: "/comptabilite", label: "Compta", icon: ReceiptEuro, active: accounting },
            ].map(({ href, label, icon: Icon, active }) => (
              <Link key={href} href={href} title={label} aria-label={label} aria-current={active ? "true" : undefined}
                className={`flex min-h-11 items-center justify-center gap-1.5 rounded-md px-1.5 py-2 text-xs font-medium ${active ? "bg-brand-600 text-white" : "text-slate-300 hover:bg-white/10"}`}>
                <Icon size={16} />
                {!collapsed && label}
              </Link>
            ))}
          </div>
          {sections.map((section) => (
            <div key={section.label}>
              {(
                <div aria-hidden={collapsed} className={`h-7 px-2.5 pb-1.5 pt-1 text-[10px] font-bold uppercase tracking-[0.13em] text-slate-500 ${collapsed ? "invisible" : ""}`}>
                  {section.label}
                </div>
              )}
              <div className="space-y-0.5">
                {section.items.map((item) => {
                  const active = item.match(pathname);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      prefetch={item.href === "/courriers" || item.href === "/admin/scans" ? true : undefined}
                      aria-label={item.label}
                      aria-current={active ? "page" : undefined}
                      title={collapsed ? item.label : undefined}
                      className={[
                        "group relative flex min-h-11 items-center gap-3 rounded-lg text-[13px] transition-colors duration-150",
                        collapsed ? "justify-center px-1.5 py-2" : "px-2.5 py-2",
                        active ? "bg-white/[0.1] font-medium text-white" : "text-slate-300 hover:bg-white/[0.06] hover:text-white",
                      ].join(" ")}
                    >
                      {active && <span className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-brand-400" />}
                      <span className={"shrink-0 " + (active ? "text-brand-300" : "text-slate-400 group-hover:text-slate-200")}>{item.icon}</span>
                      {!collapsed && <span className="truncate">{item.label}</span>}
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Export action */}
        <div className="border-t border-white/10 px-2.5 py-2">
          <a
            href="/api/export"
            title="Export Excel"
            className={"flex items-center gap-3 rounded-lg px-2.5 py-2 text-[13px] font-medium text-slate-300 transition-colors hover:bg-white/[0.06] hover:text-white " + (collapsed ? "justify-center !px-1.5 !py-1.5" : "")}
          >
            <Download size={18} strokeWidth={1.75} className="shrink-0" />
            {!collapsed && <span>Export Excel</span>}
          </a>
        </div>

        {societe && (
          <div className="border-t border-white/10 px-2.5 py-2.5">
            <div className={"mb-1.5 flex items-center gap-2.5 rounded-lg px-1 py-1 " + (collapsed ? "justify-center !px-0 !py-1.5" : "")}>
              <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white/[0.1] text-[13px] font-semibold text-white">
                {societe.charAt(0).toUpperCase()}
              </div>
              {!collapsed && (
                <div className="min-w-0 leading-tight">
                  <div className="truncate text-[12.5px] font-medium text-white">{societe}</div>
                  <div className="truncate text-[11px] text-slate-400">{admin ? "Administrateur" : "Membre"}</div>
                </div>
              )}
            </div>
            <form action="/api/logout" method="POST">
              <button
                title="Déconnexion"
                className={"flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-[13px] font-medium text-slate-300 transition-colors hover:bg-white/[0.06] hover:text-white " + (collapsed ? "justify-center !px-1.5 !py-1.5" : "")}
              >
                <LogOut size={18} strokeWidth={1.75} className="shrink-0" />
                {!collapsed && <span>Déconnexion</span>}
              </button>
            </form>
          </div>
        )}
      </aside>
    </>
  );
}
