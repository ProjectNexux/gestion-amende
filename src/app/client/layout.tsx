import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { getSociete, stopImpersonationAction } from "@/lib/auth";
import { NotificationBell } from "@/components/client/NotificationBell";
import { ClientHeaderMenu } from "./ClientHeaderMenu";
import { ClientSidebar } from "./ClientSidebar";
import { CLIENT_NAV_SECTIONS } from "./nav-config";

export const dynamic = "force-dynamic";

/**
 * Espace client (2026-08-24, refonte premium 2026-08-25, sidebar hover 2026-08-25) — deliberately
 * separate chrome from the admin app. Root layout.tsx already skips its own Sidebar/Topbar for
 * CLIENT sessions, so this is the entire nav a société customer ever sees. `ClientSidebar` shares
 * the exact same hover-expand/collapse behavior as the admin `Sidebar.tsx` (via
 * `useSidebarHover()`), fixed/overlaid so it never shifts this layout's content. NOTE: the design
 * reference shared for the visual pass used violet/indigo accents — kept to brand blue only
 * instead, per this repo's standing "no purple/violet" convention (see
 * /memories/repo/project-notes.md).
 */
export default async function ClientLayout({ children }: { children: React.ReactNode }) {
  const societe = await getSociete();
  if (!societe) redirect("/login");
  const impersonating = (await cookies()).get("impersonatingFrom")?.value ?? null;

  return (
    <div className="flex min-h-screen bg-[radial-gradient(circle_at_top,_rgba(13,148,136,0.05),_transparent_42%),_#F5F5F2]">
      <ClientSidebar societe={societe} sections={CLIENT_NAV_SECTIONS} />

      <div className="min-w-0 flex-1">
        {impersonating && (
          <div className="flex flex-col items-start justify-between gap-2 bg-amber-500 px-4 py-3 text-sm text-white sm:flex-row sm:items-center sm:px-6">
            <span>Vous consultez l&apos;espace de <strong>{societe}</strong> en tant qu&apos;administrateur.</span>
            <form action={stopImpersonationAction}>
              <button type="submit" className="min-h-11 rounded-md bg-white/20 px-3 py-2 font-medium hover:bg-white/30">
                Revenir à l&apos;administration
              </button>
            </form>
          </div>
        )}
        <header className="flex min-w-0 flex-wrap items-center justify-between gap-3 border-b border-teal-100 bg-white/90 px-4 py-4 backdrop-blur-sm sm:px-6 lg:px-8">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-teal-600">Portail société</p>
            <h1 className="text-lg font-semibold text-slate-900 [overflow-wrap:anywhere]">{societe}</h1>
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-2">
            <NotificationBell />
            <ClientHeaderMenu societe={societe} />
          </div>
        </header>
        <main className="mx-auto min-w-0 max-w-6xl p-4 sm:p-6 lg:p-8">{children}</main>
      </div>
    </div>
  );
}
