"use client";

import { useEffect, useRef } from "react";
import { Bug } from "lucide-react";
import { usePathname } from "next/navigation";

const interactive = 'a,button,input,textarea,select,summary,[role="button"],[contenteditable=true]';

// A dashboard card is a link that can span most of the viewport. Keep its actual
// label, icon and value clear, without treating its entire empty area as a button.
function occupied(control: Element): DOMRect[] {
  const box = control.getBoundingClientRect();
  if (control.tagName !== "A" || box.height < 84 || box.width < 105) return [box];
  const rects = Array.from(control.querySelectorAll("svg,img,canvas"), el => el.getBoundingClientRect());
  const nodes = document.createTreeWalker(control, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  while (nodes.nextNode()) {
    if (!nodes.currentNode.textContent?.trim()) continue;
    range.selectNodeContents(nodes.currentNode);
    rects.push(...Array.from(range.getClientRects()));
  }
  return rects.length ? rects : [box];
}

export function Launcher({ count, onOpen }: { count: number; onOpen: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  const pathname = usePathname();
  useEffect(() => {
    const button = ref.current!;
    let frame = 0;
    function place() {
      frame = 0;
      if (window.matchMedia("(max-width: 767px)").matches) { button.style.transform = "none"; return; }
      const style = getComputedStyle(button);
      const right = document.documentElement.clientWidth - parseFloat(style.right);
      const bottom = window.innerHeight - parseFloat(style.bottom);
      const controls = new Map<Element, DOMRect[]>();
      function blocked(x: number, y: number) {
        for (const dx of [0, 23, 49]) for (const dy of [-4, 22, 46]) {
          for (const el of document.elementsFromPoint(x + dx, y + dy)) {
            const control = el.closest(interactive);
            if (!control || control === button || control.closest(".ca-desk,.ca-nav,.ca-scrim")) continue;
            if (!controls.has(control)) controls.set(control, occupied(control));
            if (controls.get(control)!.some(r => r.left < x + 52 && r.right > x - 3 && r.top < y + 49 && r.bottom > y - 7)) return true;
          }
        }
        return false;
      }
      let next = "none";
      // Try the closest positions first, including next to a floating action.
      outer: for (let distance = 0; distance < bottom - 50; distance += 54) {
        for (let left = 0; left <= Math.min(distance, 162, right - 50); left += 54) {
          const up = distance - left;
          if (blocked(right - 46 - left, bottom - 46 - up)) continue;
          next = "translate(" + -left + "px," + -up + "px)";
          break outer;
        }
      }
      if (button.style.transform !== next) button.style.transform = next;
    }
    function schedule() { if (!frame) frame = requestAnimationFrame(place); }
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "open", "hidden"] });
    window.addEventListener("scroll", schedule, true);
    window.addEventListener("resize", schedule);
    window.addEventListener("transitionend", schedule);
    schedule();
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("transitionend", schedule);
    };
  }, [pathname]);
  const unread = count === 1 ? ", 1 notification non lue" : count ? ", " + count + " notifications non lues" : "";
  return <button type="button" ref={ref} className="ca-bug" title="Assistance et tickets"
    aria-label={"Assistance et tickets" + unread} aria-haspopup="dialog" onClick={onOpen}>
    <Bug size={21}/><span className="ca-dock-label">Assistance et tickets</span>{count > 0 && <b aria-live="polite">{count > 99 ? "99+" : count}</b>}
  </button>;
}
