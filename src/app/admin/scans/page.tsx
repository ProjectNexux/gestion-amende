import Centre from "@/components/centre/Centre"
import {loadCentre} from "@/lib/centre/load"
import { redirect } from "next/navigation";
import { isAdminSession, requireSociete } from "@/lib/auth";
import { getVisibleSocieteFilter } from "@/lib/org-scope";
import { getReceivedScans } from "@/lib/received-scans";
import { ScansWorkspace } from "./ScansWorkspace";

export default async function ScansPage({searchParams}:{searchParams:Promise<{classique?:string;filter?:string;periode?:string;diagnostic?:string}>}) {
  await requireSociete();
  if (!(await isAdminSession())) redirect("/courriers");
  const p=await searchParams
  if(!p.classique&&!p.filter)return <Centre key={(p.periode||"")+"-"+p.diagnostic} initial={await loadCentre()} period={p.periode==="jour"||p.periode==="avant"?p.periode:""} diagnostic={p.diagnostic==="1"}/>
  return <ScansWorkspace initialScans={await getReceivedScans(await getVisibleSocieteFilter())} />;
}

