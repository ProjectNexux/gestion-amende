"use client";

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
  return (
    <div className="flex min-h-screen">
      <Sidebar societe={societe} admin={admin}/>
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar
          societe={societe}
          admin={admin}
          organizationName={organizationName}
        />
        <main className="flex-1 overflow-auto">
          <div className="mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8">{children}</div>
        </main>
      </div>
    </div>
  );
}
