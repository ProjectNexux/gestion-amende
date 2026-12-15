"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export function InboxRefresh({ active }: { active: boolean }) {
  const router = useRouter();
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible" && !document.querySelector('[role="dialog"]')) router.refresh();
    }, active ? 4000 : 15000);
    return () => window.clearInterval(timer);
  }, [active, router]);
  return null;
}
