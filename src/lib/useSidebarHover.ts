"use client";
import {useEffect,useRef,useState} from "react";
import {usePathname} from "next/navigation";
import {useDisplaySettings} from "@/components/Workspace";

export function useSidebarHover() {
  const display=useDisplaySettings();
  const {prefs,mobile,setMobile,settings,setSettings}=display;
  const [hover,setHover]=useState(false);
  const [keyboard,setKeyboard]=useState(false);
  const timer=useRef<ReturnType<typeof setTimeout>>();
  const rail=useRef<HTMLElement>(null);
  const pathname=usePathname();
  useEffect(()=>()=>clearTimeout(timer.current),[]);
  useEffect(()=>{setKeyboard(false)},[pathname]);
  useEffect(()=>{
    const close=(e:PointerEvent)=>{if (!rail.current?.contains(e.target as Node)){setSettings(false);setKeyboard(false)}};
    function key(e:KeyboardEvent) {
      if(e.key==="Escape"){setSettings(false);setMobile(false);setHover(false);setKeyboard(false)}
      if(e.key!=="Tab"||!mobile)return;
      const tabs=Array.from(rail.current?.querySelectorAll<HTMLElement>("a,button:not(:disabled),select,input")??[]).filter(n=>n.getClientRects().length);
      const first=tabs[0],last=tabs.at(-1);
      if(e.shiftKey && document.activeElement===first){e.preventDefault();last?.focus()}
      else if(!e.shiftKey && document.activeElement===last){e.preventDefault();first?.focus()}
    }
    document.addEventListener("pointerdown",close);document.addEventListener("keydown",key);
    return ()=>{document.removeEventListener("pointerdown",close);document.removeEventListener("keydown",key)};
  },[mobile,setMobile,setSettings]);
  function enter(){clearTimeout(timer.current);if(matchMedia("(hover:hover) and (pointer:fine)").matches)setHover(true)}
  function leave(){clearTimeout(timer.current);timer.current=setTimeout(()=>setHover(false),165)}
  return {...display,rail,enter,leave,setKeyboard,expanded:prefs.pinned||hover||keyboard||settings||mobile};
}

