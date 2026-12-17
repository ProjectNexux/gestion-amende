import { NavigationFeedback } from "@/components/NavigationFeedback";
import type { Metadata } from "next";
import { Suspense } from "react";
import { Inter } from "next/font/google";
import "./globals.css";
import "./workspace.css";
import "./support.css";
import {Workspace} from "@/components/Workspace";
import {workspaceIdentity} from "@/lib/support/session";
import { AppShell } from "@/components/AppShell";
import { OnboardingTour } from "@/components/OnboardingTour";
import { getSociete, isAdminSession, isClientSession, getUserId } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const inter = Inter({ subsets: ["latin"], variable: "--font-sans", display: "swap" });

export const metadata: Metadata = {
  title: "CoreAdmin",
  description: "Scannez et gérez les avis de contravention de votre flotte",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const societe = await getSociete();
  const isAdmin = await isAdminSession();
  // Espace client (2026-08-24): the CLIENT role never sees the admin Sidebar/Topbar — its own
  // /client/layout.tsx renders a completely separate, minimal chrome instead.
  const isClient = await isClientSession();
  const me = societe ? await workspaceIdentity() : null;

  // Assistance intégrée (2026-09-24): visite guidée facultative, uniquement pour un compte admin
  // qui ne l'a ni terminée ni passée — jamais proposée à un compte client ou société standard.
  let onboarding: { status: string; step: number } | null = null;
  let organizationName: string | null = null;
  if (isAdmin) {
    const userId = await getUserId();
    const user = userId
      ? await prisma.user.findUnique({
          where: { id: userId },
          select: { onboardingStatus: true, onboardingStep: true, organizationMember: { select: { organization: { select: { name: true } } } } },
        })
      : null;
    if (user) onboarding = { status: user.onboardingStatus, step: user.onboardingStep };
    organizationName = user?.organizationMember?.organization?.name ?? null;
  }

  return (
    <html lang="fr" className={inter.variable}>
      <body>
        <Suspense fallback={null}><NavigationFeedback /></Suspense>
        <div className="min-h-screen bg-surface-base">
          {onboarding?.status === "pending" && <OnboardingTour initialStep={onboarding.step} />}
          {societe ? <Workspace key={me?.id ?? societe} allowed={!!me} support={!!me?.support} canStyle={!!me?.canStyle}
            initial={{pinned:me?.pinned??false,theme:me?.theme??"system",accent:me?.accent??(isClient?"#0d9488":"#3157d5")}}>
          {!isClient ? (
            <AppShell societe={societe} admin={isAdmin} organizationName={organizationName}>
              {children}
            </AppShell>
          ) : (
            children
          )}
          </Workspace> : children}
        </div>
      </body>
    </html>
  );
}
