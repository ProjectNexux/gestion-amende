import { redirect } from "next/navigation";
import { isAdminSession, requireSociete } from "@/lib/auth";
import { getVisibleSocieteFilter } from "@/lib/org-scope";
import { getReceivedScans } from "@/lib/received-scans";
import { ScansWorkspace } from "./ScansWorkspace";

export default async function ScansPage() {
  await requireSociete();
  if (!(await isAdminSession())) redirect("/courriers");
  return <ScansWorkspace initialScans={await getReceivedScans(await getVisibleSocieteFilter())} />;
}
