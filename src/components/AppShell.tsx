"use client";

import { useCallback, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Sidebar } from "@/components/Sidebar";
import { Topbar } from "@/components/Topbar";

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
  const [mobileOpen, setMobileOpen] = useState(false);
  const pathname = usePathname();

  // Close the mobile drawer whenever the route changes.
  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  const toggleCollapsed = useCallback(() => setCollapsed((value) => !value), []);

  return (
    <div className="flex min-h-screen">
      <Sidebar
        societe={societe}
        admin={admin}
        collapsed={collapsed && !mobileOpen}
        onToggleCollapsed={toggleCollapsed}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />
      <div className={`hidden shrink-0 lg:block ${collapsed ? "w-[64px]" : "w-[252px]"}`} />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar
          societe={societe}
          admin={admin}
          organizationName={organizationName}
          onOpenMobile={() => setMobileOpen(true)}
        />
        <main className="flex-1 overflow-auto">
          <div className="mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8">{children}</div>
        </main>
      </div>
    </div>
  );
}
