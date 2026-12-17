"use client";
import { createContext, useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Menu, Pin, PinOff, Moon, Sun } from "lucide-react";
import { supportRequest, explain } from "./support/api";
import { Support } from "./support/Support";
import type { Preferences } from "@/lib/support/types";

function useDisplay(initial:Preferences, allowed:boolean, canStyle:boolean) {
  const [prefs,setPrefs]=useState(initial);
  const [mobile,setMobile]=useState(false);
  const [settings,setSettings]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [expired,setExpired]=useState(!allowed);
  const pathname=usePathname();
  const opener=useRef<HTMLButtonElement>(null);
  useEffect(()=>{
    const expire=()=>setExpired(true);
    window.addEventListener("workspace-expired",expire);
    return ()=>window.removeEventListener("workspace-expired",expire);
  },[]);
  useEffect(()=>{setMobile(false);setSettings(false)},[pathname]);
  useEffect(()=>{
    const mq=matchMedia("(max-width: 1023px), (hover: none), (pointer: coarse)");
    function reset(){setMobile(false);setSettings(false)}
    mq.addEventListener("change",reset);
    return ()=>mq.removeEventListener("change",reset);
  },[]);
  useEffect(()=>{
    if(!mobile)return;
    const before=document.body.style.overflow;
    document.body.style.overflow="hidden";
    const trigger=opener.current;
    document.querySelector<HTMLElement>(".ca-nav .ca-close")?.focus();
    return ()=>{document.body.style.overflow=before;trigger?.focus({preventScroll:true})};
  },[mobile]);
  async function save(change:Partial<Preferences>) {
    if (busy) return;
    const next={...prefs,...change};
    setError(""); setPrefs(next);
    if (expired) { setError("Reconnectez-vous pour mémoriser vos réglages."); return }
    setBusy(true);
    try {
      await supportRequest("",{action:"preferences",pinned:next.pinned,theme:next.theme,...(change.accent?{secondary:change.accent}:{})});
    } catch (e) {setPrefs(prefs);setError(explain(e))}
    finally {setBusy(false)}
  }
  return {prefs,mobile,setMobile,settings,setSettings,opener,busy,save,canStyle,error,expired};
}
const Context=createContext<ReturnType<typeof useDisplay>|null>(null);
export function useDisplaySettings(){return useContext(Context)!}
export function Workspace({initial,allowed,support,canStyle,children}:{
  initial:Preferences;allowed:boolean;support:boolean;canStyle:boolean;children:ReactNode
}){
  const display=useDisplay(initial,allowed,canStyle);
  const {accent,theme}=display.prefs;
  const [r,g,b]=[1,3,5].map(i=>parseInt(accent.slice(i,i+2),16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
  const contrast=r*.2126+g*.7152+b*.0722>.179?"#081221":"white";
  return <Context.Provider value={display}>
    <div className="ca-workspace" data-theme={theme} style={{"--ca-accent":accent,"--ca-ink":contrast} as CSSProperties}>
      {children}
      {display.error && <div role="alert" className="ca-toast">{display.error}</div>}
      <Support enabled={!display.expired} support={support&&!display.expired}/>
    </div>
  </Context.Provider>
}
function AppearanceShortcut() {
  const { prefs, busy, save } = useDisplaySettings();
  const [systemDark, setSystemDark] = useState<boolean>();
  useEffect(() => {
    const query = matchMedia("(prefers-color-scheme: dark)");
    const sync = () => setSystemDark(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);
  const dark = prefs.theme === "system" ? systemDark : prefs.theme === "dark";
  const hint = dark === undefined ? "Changer de thème" : dark ? "Passer en mode clair" : "Passer en mode sombre";
  return (
    <button className="ca-control ca-appearance" type="button" aria-label={hint} title={hint}
      disabled={busy || dark === undefined} onClick={() => save({ theme: dark ? "light" : "dark" })}>
      {dark === undefined ? null : dark ? <Sun size={18}/> : <Moon size={18}/>}
    </button>
  );
}

export function NavControls(){
  const {opener,mobile,setMobile,prefs,busy,save}=useDisplaySettings();
  const label=prefs.pinned?"Mode épinglé · Revenir au mode automatique":"Mode automatique · Épingler le menu";
  return <>
    <button type="button" ref={opener} className="ca-control ca-mobile" aria-label="Ouvrir le menu" aria-controls="primary-nav" aria-expanded={mobile} onClick={()=>setMobile(true)}><Menu size={19}/></button>
    <button type="button" className="ca-control ca-pin" title={label} aria-label={label} aria-pressed={prefs.pinned} disabled={busy} onClick={()=>save({pinned:!prefs.pinned})}>
      {prefs.pinned?<PinOff size={17}/>:<Pin size={17}/>}
    </button>
    <AppearanceShortcut/>
  </>
}

