"use client";

import { useEffect, useState } from "react";
import { usePathname, useSearchParams, useRouter } from "next/navigation";

/** Non-blocking acknowledgement for internal links, including query-only filters. */
export function NavigationFeedback() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  useEffect(() => { setPending(false); }, [pathname, search]);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const prefetched = new Set<string>();
    function destination(event: Event) {
      const target = event.target;
      const anchor = target instanceof Element ? target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!anchor || anchor.target && anchor.target !== "_self" || anchor.hasAttribute("download")) return null;
      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== location.origin || url.pathname.startsWith("/api/") || /\.(pdf|xlsx?|csv|png|jpe?g)$/i.test(url.pathname)) return null;
      if (url.pathname === location.pathname && url.search === location.search) return null;
      return { anchor, href: url.pathname + url.search };
    }
    function click(event: MouseEvent) {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !destination(event)) return;
      setPending(true);
      // A cancelled or failed navigation must never leave a permanent busy indicator.
      clearTimeout(timer);
      timer = setTimeout(() => setPending(false), 15000);
    }
    function prepare(event: Event) {
      const link = destination(event);
      if (!link || !link.anchor.closest("nav") || prefetched.has(link.href) || prefetched.size >= 20) return;
      prefetched.add(link.href);
      router.prefetch(link.href);
    }
    const done = () => setPending(false);
    // Capture sees Next's links before their own handler prevents native navigation.
    document.addEventListener("click", click, true);
    document.addEventListener("pointerover", prepare, { passive: true });
    document.addEventListener("focusin", prepare);
    window.addEventListener("popstate", done);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("click", click, true);
      document.removeEventListener("pointerover", prepare);
      document.removeEventListener("focusin", prepare);
      window.removeEventListener("popstate", done);
    };
  }, [router]);
  return pending ? <div role="status" aria-live="polite" className="pointer-events-none fixed right-4 top-2 z-[200] flex items-center gap-2 rounded-full bg-slate-900 px-3 py-2 text-xs font-medium text-white shadow-lg"><span className="h-3 w-3 animate-spin rounded-full border-2 border-white/30 border-t-white" aria-hidden="true" />Ouverture en cours…</div> : null;
}
