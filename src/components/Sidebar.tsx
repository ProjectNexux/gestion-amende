"use client";

import {useEffect,useState} from "react";
import { useSidebarHover } from "@/lib/useSidebarHover";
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
  Settings, ChevronUp,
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

export type NavSection = {
  label: string;
  items: NavItem[];
};

const ICON = { size: 18, strokeWidth: 1.75 } as const;

const NAV_SECTIONS: NavSection[] = [
  {
    label: "Traitement documentaire",
    items: [
      { href: "/", label: "Vue d'ensemble", icon: <LayoutGrid {...ICON} />, match: (p) => p === "/" },
      { href: "/admin/scans", label: "À traiter", icon: <Inbox {...ICON} />, match: (p) => p.startsWith("/admin/scans") },
      ...([["verifier","À vérifier",FileWarning],["pret","Prêts à transmettre",Send],["bloque","Bloqués",ShieldCheck],["transmis","Transmis",MailOpen],["lots","Historique des lots",Layers],["scanners","Scanners",Inbox]] as const).map(([id,label,Icon])=>({href:"/admin/traitement/"+id,label,icon:<Icon {...ICON}/>,match:(p:string)=>p==="/admin/traitement/"+id,adminOnly:true})),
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

export function Sidebar({societe,admin=false,clientSections}:{societe:string;admin?:boolean;clientSections?:NavSection[]}) {
  const pathname=usePathname();
  const client=!!clientSections;
  const {rail,expanded,mobile,setMobile,enter,leave,setKeyboard,settings,setSettings,prefs,busy,save,canStyle}=useSidebarHover();
  const [counts,setCounts]=useState<Record<string,number>>({});
  useEffect(()=>{
    setCounts({});
    const update=(e:Event)=>setCounts((e as CustomEvent).detail);
    window.addEventListener("centre-counts",update);window.dispatchEvent(new Event("centre-request"));
    return ()=>window.removeEventListener("centre-counts",update);
  },[pathname]);
  const accounting=pathname==="/comptabilite"||pathname.startsWith("/comptabilite/");
  const sections=clientSections??(accounting?ACCOUNTING_SECTIONS:NAV_SECTIONS);
  const close=()=>{setMobile(false);setSettings(false)};
  const brand=client?"Portail société":"Gestion documentaire";
  const Logo=client?Building2:ShieldCheck;
  return <>
    {mobile&&<button type="button" className="ca-scrim" tabIndex={-1} aria-label="Fermer la navigation" onClick={close}/>}
    <aside ref={rail} id="primary-nav" className="ca-nav" aria-label="Navigation principale"
      data-expanded={expanded} data-mobile={mobile} data-client={client}
      onMouseEnter={enter} onMouseLeave={leave}
      onFocus={e=>{if(e.target.matches(":focus-visible"))setKeyboard(true)}}
      onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget)){setKeyboard(false);if(e.relatedTarget)setSettings(false)}}}
      onKeyDown={e=>{if(e.key==="Tab")setKeyboard(true)}}>
      <div className="ca-brand">
        <Link href={client?"/client":"/"} onClick={close} title="CoreAdmin" aria-label="CoreAdmin">
          <span><Logo size={20}/></span><div className="ca-caption"><b>CoreAdmin</b><small>{brand}</small></div>
        </Link>
        <button type="button" aria-label="Fermer le menu" className="ca-mobile ca-close" onClick={close}><X size={20}/></button>
      </div>
      <nav className="ca-links">
        {!client && <div className="ca-switch">
          {[{href:"/",label:"Admin",icon:ShieldCheck,active:!accounting},{href:"/comptabilite",label:"Compta",icon:ReceiptEuro,active:accounting}].map(({href,label,icon:Icon,active})=>
            <Link key={href} href={href} className="ca-row" aria-label={label} title={label} onClick={close} aria-current={active?"true":undefined}>
              <Icon {...ICON}/><span className="ca-caption">{label}</span>
            </Link>)}
        </div>}
        {sections.map(section=>{
          const items=section.items.filter(item=>admin||!item.adminOnly);
          if(!items.length)return null;
          return <div key={section.label}>
            <div className="ca-section"><span className="ca-caption">{section.label}</span></div>
            {items.map(item=><Link className="ca-row" key={item.href} href={item.href} onClick={close}
              prefetch={item.href==="/courriers"||item.href==="/admin/scans"?true:undefined}
              aria-label={item.label} title={item.label} aria-current={item.match(pathname)?"page":undefined}>
              {item.icon}<span className="ca-caption">{item.label}</span>
              {counts[item.href]!=null&&<span className="ca-count ca-caption">{counts[item.href]}</span>}
            </Link>)}
          </div>
        })}
      </nav>
      <div className="ca-bottom">
        {!client&&<a href="/api/export" className="ca-row" title="Export Excel" aria-label="Export Excel"><Download {...ICON}/><span className="ca-caption">Export Excel</span></a>}
        {client&&<Link href="/client/profil" title="Mon profil" aria-label="Mon profil" className="ca-row" aria-current={pathname==="/client/profil"?"page":undefined} onClick={close}><Users {...ICON}/><span className="ca-caption">Mon profil</span></Link>}
        <button className="ca-row" type="button" aria-expanded={settings} onClick={()=>setSettings(!settings)} title="Paramètres" aria-label="Paramètres">
          <Settings {...ICON}/><span className="ca-caption">Paramètres</span><ChevronUp className="ca-caption ca-chevron" size={14}/>
        </button>
        {settings&&<div className="ca-settings">
          <label>Apparence<select value={prefs.theme} disabled={busy} onChange={e=>save({theme:e.target.value})}>
            <option value="system">Système</option><option value="light">Clair</option><option value="dark">Sombre</option>
          </select></label>
          {canStyle&&<form onSubmit={e=>{e.preventDefault();save({accent:String(new FormData(e.currentTarget).get("accent"))})}}>
            <label>Couleur de l’espace<input type="color" name="accent" defaultValue={prefs.accent}/></label>
            <button type="submit" disabled={busy}>Appliquer</button>
          </form>}
        </div>}
        <form action="/api/logout" method="POST"><button type="submit" className="ca-row" title="Déconnexion" aria-label="Déconnexion">
          <LogOut {...ICON}/><span className="ca-caption">Déconnexion<small>{societe}</small></span>
        </button></form>
      </div>
    </aside>
    <div className="ca-space" data-expanded={expanded} aria-hidden="true"/>
  </>;
}
