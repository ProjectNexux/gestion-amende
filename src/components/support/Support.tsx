"use client";
import {useEffect,useRef,useState} from "react";
import {ArrowLeft, Bell, Bug, CheckCircle2, ChevronRight, CircleCheck, Inbox, Layers, LoaderCircle, Send, Ticket as TicketIcon, X} from "lucide-react";
import {endpoint,severities,statuses,sensitive,type Ticket,type TicketRow,type Alert,type Status} from "@/lib/support/types";
import {supportRequest,explain} from "./api";
import {Report} from "./Report";
import {Launcher} from "./Launcher";

const tabs = [
  ["report","Signaler un bug",Bug],["mine","Mes tickets",TicketIcon],["inbox","Notifications",Bell],["all","Tous les tickets",Layers],
] as const;
type Tab = typeof tabs[number][0];
const time = (s:string)=>new Date(s).toLocaleString("fr-FR",{dateStyle:"medium",timeStyle:"short"});
const ref = (id:number)=>"#"+String(id).padStart(5,"0");
const filters=Object.entries(statuses).map(([v,label])=><option key={v} value={v}>{label}</option>);
function State({value}:{value:Status}){return <span className="ca-state" data-status={value}>{statuses[value]}</span>}
function Person({item}:{item:TicketRow}){
  return item.author&&item.company?<small>{item.company.nom} · {item.author.prenom} {item.author.nom}</small>:null;
}
type Listing = {rows:TicketRow[]|Alert[];more:boolean;count?:number};
export function Support({enabled,support}:{enabled:boolean;support:boolean}){
  const dialog=useRef<HTMLDialogElement>(null),seq=useRef(0),badgeSeq=useRef(0);
  const [open,setOpen]=useState(false),[tab,setTab]=useState<Tab>("report"),[id,setId]=useState(0);
  const [ticket,setTicket]=useState<Ticket>(),[list,setList]=useState<Listing>();
  const [count,setCount]=useState(0),[filter,setFilter]=useState(""),[page,setPage]=useState(0);
  const [error,setError]=useState(""),[success,setSuccess]=useState(""),[revision,refresh]=useState(0);
  useEffect(()=>{
    if(!enabled){setCount(0);setTicket(undefined);setList(undefined);return}
    const poll=()=>{
      if(document.hidden)return;
      const n=++badgeSeq.current;
      supportRequest<{count:number}>("?view=badge").then(data=>{if(n===badgeSeq.current)setCount(data.count)}).catch(()=>{});
      if(open&&(id||tab!=="report"))refresh(v=>v+1);
    };
    poll();
    const timer=setInterval(poll,15000);
    window.addEventListener("focus",poll);document.addEventListener("visibilitychange",poll);
    return ()=>{++badgeSeq.current;clearInterval(timer);window.removeEventListener("focus",poll);document.removeEventListener("visibilitychange",poll)};
  },[enabled,open,tab,id]);
  useEffect(()=>{
    const panel=dialog.current!;
    if(open&&!panel.open)panel.showModal();
    if(!open&&panel.open)panel.close();
  },[open]);
  useEffect(()=>{
    if(!enabled||!open||(!id&&tab==="report"))return;
    const generation=++seq.current;
    const url=id?"?view=ticket&number="+id:"?view="+tab+"&page="+page+(filter?"&status="+filter:"");
    supportRequest<Listing|Ticket>(url).then(data=>{
      if(generation!==seq.current)return;
      setError("");
      if("events" in data)setTicket(data);
      else {setList(data);if(data.count!=null)setCount(data.count)}
    }).catch(err=>{if(generation===seq.current){setError(explain(err));setTicket(undefined);setList(undefined)}});
    return ()=>{++seq.current};
  },[id,open,enabled,tab,page,filter,revision]);
  // Acknowledge only events that were actually loaded into the visible conversation.
  useEffect(()=>{
    if(!open||!enabled||!ticket?.unread.length||ticket.number!==id||document.hidden)return;
    const version=++badgeSeq.current;
    supportRequest<{count:number}>("",{action:"read",number:id,events:ticket.unread}).then(({count})=>{
      if(badgeSeq.current===version)setCount(count);
      if(ticket.unread.length===200)refresh(v=>v+1);
    }).catch(err=>setError(explain(err)));
  },[ticket,id,open,enabled]);
  function reset(){
    ++seq.current;setTicket(undefined);setList(undefined);setError("");setSuccess("");
    dialog.current?.querySelector(".ca-scroll")?.scrollTo(0,0);
  }
  function change(t:Tab){reset();setTab(t);setId(0);setFilter("");setPage(0);refresh(v=>v+1)}
  useEffect(()=>{
    function openInbox(){ change("inbox"); setOpen(true) }
    window.addEventListener("coreadmin:notifications",openInbox);
    return ()=>window.removeEventListener("coreadmin:notifications",openInbox);
  },[]);
  function show(n:number){reset();setId(n)}
  function close(){reset();setOpen(false);setId(0)}
  return <>
    <Launcher count={count} onOpen={()=>{change(count?"inbox":"report");setOpen(true)}}/>
    <dialog ref={dialog} className="ca-desk" aria-labelledby="ca-support-heading" onCancel={e=>{e.preventDefault();close()}}
      onClick={e=>{if(e.target===dialog.current)close()}}>
      <div className="ca-inner">
        <header className="ca-head">
          <div className="ca-symbol"><Bug size={21}/></div>
          <div><small>COREADMIN</small><h2 id="ca-support-heading">Assistance</h2></div>
          <button type="button" className="ca-icon" aria-label="Fermer l’assistance" onClick={close}><X size={19}/></button>
        </header>
        {enabled?<div className="ca-tabs" data-global={support}>
          {tabs.filter(([key])=>key!=="all"||support).map(([key,title,Icon])=>
            <button type="button" key={key} aria-pressed={tab===key} onClick={()=>change(key)}><Icon size={15}/>{title}{key==="inbox"&&count>0&&<b>{count}</b>}</button>)}
        </div>:null}
        <section className="ca-scroll">
          {!enabled?<div className="ca-empty"><TicketIcon/><b>Session à vérifier</b><p>Si vous venez de vous connecter dans un autre onglet, actualisez cette page. En aperçu client, revenez à votre espace.</p>
              <button type="button" className="ca-primary" onClick={()=>window.location.reload()}>Actualiser la page</button>
              <a href="/login" className="underline">Se connecter à CoreAdmin</a></div>:<>
            {success&&<div role="status" className="ca-success"><CircleCheck size={18}/>{success}</div>}
            {error&&<div className="ca-error" role="alert">{error} <button type="button" onClick={()=>refresh(v=>v+1)}>Réessayer</button></div>}
            <Report active={open&&tab==="report"&&!id} onSent={n=>{change("mine");setId(n);setSuccess("Signalement envoyé · Ticket "+ref(n))}}/>
            {id>0?<><button type="button" className="ca-back" onClick={()=>show(0)}><ArrowLeft size={15}/>Retour à la liste</button>
              {ticket&&<Thread key={ticket.number} ticket={ticket} support={support} updated={()=>refresh(v=>v+1)}/>}</>:
              tab!=="report"&&<>
              {tab==="all"&&support&&<label className="ca-filter">Statut<select value={filter} onChange={e=>{reset();setFilter(e.target.value);setPage(0)}}><option value="">Tous les statuts</option>{filters}</select></label>}
              {list?.rows.map(row=>"event" in row?
                <button type="button" key={row.eventId} className="ca-item" data-unread={!row.readAt} onClick={()=>show(row.event.ticket.number)}>
                  <small>{row.readAt?"Lu":"Non lu"} · {time(row.createdAt)}</small>
                  <strong>{row.event.kind==="created"?"Nouveau ticket":row.event.kind==="status"?"Statut modifié":"Nouvelle réponse"}</strong>
                  <span>{ref(row.event.ticket.number)} · {row.event.ticket.title}</span><ChevronRight size={16}/>
                </button>:
                <button type="button" key={row.number} className="ca-item" onClick={()=>show(row.number)}>
                  <span className="ca-meta">{ref(row.number)} <State value={row.status}/></span>
                  <strong>{row.title}</strong><Person item={row}/><small>{severities[row.severity]} · {time(row.createdAt)}</small><ChevronRight size={16}/>
                </button>)}
              {list?.rows.length===0&&<div className="ca-empty"><Inbox size={29}/><b>{tab==="inbox"?"Aucune notification":"Aucun ticket"}</b>{tab==="mine"&&<button type="button" onClick={()=>change("report")}>Signaler un bug</button>}</div>}
              {list&&(page>0||list.more)&&<div className="ca-pages">{[-1,1].map(delta=><button type="button" key={delta} disabled={delta<0?!page:!list.more} onClick={()=>{reset();setPage(page+delta)}}>{delta<0?"Précédent":"Suivant"}</button>)}</div>}
            </>}
            {!error&&(id?!ticket:tab!=="report"&&!list)&&<div className="ca-empty" role="status"><LoaderCircle className="animate-spin"/>Chargement…</div>}
          </>}
        </section>
      </div>
    </dialog>
  </>
}

function Thread({ticket:t,support,updated}:{ticket:Ticket;support:boolean;updated:()=>void}){
  const [body,setBody]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState("");
  const [zoom,setZoom]=useState(false);
  const nonce=useRef(""),lock=useRef(false);
  async function send(status?:string){
    if(lock.current)return;
    if(!status&&(!body.trim()||sensitive(body))){setError("Rédigez une réponse sans information confidentielle.");return}
    setBusy(true);lock.current=true;setError("");
    try{
      nonce.current ||= crypto.randomUUID();
      await supportRequest("",status?{number:t.number,action:"status",status,nonce:crypto.randomUUID()}:{number:t.number,action:"reply",body,nonce:nonce.current});
      if(!status){setBody("");nonce.current=""}
      updated();
    }catch(err){setError(explain(err))}
    finally{lock.current=false;setBusy(false)}
  }
  return <article className="ca-thread">
    <div className="ca-meta">{ref(t.number)} <State value={t.status}/> <span>{severities[t.severity]}</span></div>
    <h3>{t.title}</h3><Person item={t}/><small>{time(t.createdAt)}</small>
    <p className="ca-body">{t.description}</p>
    {t.image&&<button type="button" className="ca-shot" aria-expanded={zoom} onClick={()=>setZoom(!zoom)}>
      <img src={endpoint+"?view=image&number="+t.number} loading="lazy" alt="Capture d’écran du ticket"/>{zoom?"Réduire":"Agrandir la capture"}
    </button>}
    {support&&<>
      <details><summary>Contexte technique</summary><p>{t.page} · {t.browser} · {t.viewport} px</p></details>
      <label className="ca-filter">Statut<select disabled={busy} value={t.status} onChange={e=>send(e.target.value)}>{filters}</select></label>
    </>}
    <h4>Historique</h4>
    <ol>{t.events.map(e=><li key={e.id} className={e.kind==="reply"?"ca-message":"ca-event"} data-support={e.support}>
      {e.kind==="reply"?<><b>{e.support?"Support":t.own?"Vous":"Auteur"}</b><p className="ca-body">{e.body}</p></>:
        <span><CheckCircle2 size={13}/>{e.kind==="created"?"Ticket créé":"Support · "+statuses[e.body as Status]}</span>}
      <small>{time(e.createdAt)}</small>
    </li>)}</ol>
    <form className="ca-form" onSubmit={e=>{e.preventDefault();send()}}>
      <label>Répondre<textarea rows={3} maxLength={4000} value={body} disabled={busy} required placeholder="Écrire un message…" onChange={e=>{setBody(e.target.value);nonce.current=""}}/></label>
      {error&&<p role="alert" className="ca-error">{error}</p>}
      <button type="submit" className="ca-primary" disabled={busy||!body.trim()}>{busy?<LoaderCircle className="animate-spin" size={16}/>:<Send size={16}/>}Envoyer la réponse</button>
    </form>
  </article>
}

