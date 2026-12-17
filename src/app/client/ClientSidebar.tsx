"use client";

import { Sidebar } from "@/components/Sidebar";
import { Users, LayoutDashboard, FileWarning, FolderOpen, Send, Star, UserCircle, LifeBuoy, type LucideIcon } from "lucide-react";
import type { ClientNavSection } from "./nav-config";

const ICONS: Record<string, LucideIcon> = {
  Users,
  LayoutDashboard,
  FileWarning,
  FolderOpen,
  Send,
  Star,
  UserCircle,
  LifeBuoy,
};

export function ClientSidebar({societe,sections}:{societe:string;sections:ClientNavSection[]}) {
  return <Sidebar societe={societe} clientSections={sections.map(s=>({
    label:s.label??"Mon espace client",
    items:s.items.filter(i=>i.href!=="/client/profil").map(i=>{
      const Icon=ICONS[i.icon];
      return {...i,icon:<Icon size={18} strokeWidth={1.75}/>,match:(p:string)=>p===i.href||(i.href!=="/client"&&p.startsWith(i.href+"/"))};
    }),
  }))}/>;
}
