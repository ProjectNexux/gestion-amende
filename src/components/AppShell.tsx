"use client";

import { useCallback, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Sidebar } from "@/components/Sidebar";
import { Topbar } from "@/components/Topbar";

// Mouse users get a persistent icon rail that expands over the content on hover.
// Touch devices retain the drawer button, since they cannot hover.
export function AppShell({
  societe,
  admin,
  organizationName,
  children,
}: {
  societe: string;
  admin: boolean;
  organizationName?: string | null;
  children: React.ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [hoverMode, setHoverMode] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [keyboardFocus, setKeyboardFocus] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const pathname = usePathname();

  useEffect(() => {
    const query = window.matchMedia("(hover: hover) and (pointer: fine)");
    const update = () => { setHoverMode(query.matches); setHovered(false); setKeyboardFocus(false); };
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  // Close the mobile drawer whenever the route changes.
  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  const toggleCollapsed = useCallback(() => setCollapsed((value) => !value), []);
  const railCollapsed = hoverMode ? !hovered && !keyboardFocus : collapsed;

  return (
    <div className="flex min-h-screen">
      <Sidebar
        societe={societe}
        admin={admin}
        collapsed={railCollapsed}
        hoverMode={hoverMode}
        onHoverChange={setHovered}
        onKeyboardFocusChange={setKeyboardFocus}
        onToggleCollapsed={toggleCollapsed}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />
      {/* Expansion overlays the page, so moving the mouse never shifts its content. */}
      <div className={hoverMode ? "w-[56px] shrink-0" : `hidden shrink-0 lg:block ${collapsed ? "w-[56px]" : "w-[264px]"}`} />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar
          societe={societe}
          admin={admin}
          organizationName={organizationName}
          onOpenMobile={() => hoverMode ? setHovered((value) => !value) : setMobileOpen(true)}
        />
        <main className="flex-1 overflow-auto">
          <div className="mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8">{children}</div>
        </main>
      </div>
    </div>
  );
}
