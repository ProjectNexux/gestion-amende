"use client"
import {useState,useEffect} from "react"
import {CheckCircle2,AlertTriangle,LockKeyhole,Send,UploadCloud,Search,ArrowRight,Inbox,FileText,X,ChevronRight,ScanLine,History} from "lucide-react"
import {grade,exceptions,reviewDraft,needsReference,grouped,profilesValid,type Command,type Entry,type Panel,type Reply,type Stage} from "@/lib/centre/rules"
import {firstBlocked,isWaiting} from "@/lib/centre/worklist"
import {ReviewDialog} from "./ReviewDialog"
import {Diagnostic} from "./Diagnostic"
import {evidence,evidenceLabels,windowFor} from "@/lib/centre/diagnostic"
import {parisDay} from "@/lib/dashboard-metrics"
import {operate} from "@/app/admin/traitement/actions"

const stages={pret:"Prêts à transmettre",verifier:"À vérifier",bloque:"Bloqués",transmis:"Transmis"}
const badges={pret:"bg-emerald-50 text-emerald-800",verifier:"bg-amber-50 text-amber-900",bloque:"bg-red-50 text-red-800",transmis:"bg-blue-50 text-blue-800"}
const money=(n:number|null)=>n==null?"—":n.toLocaleString("fr-FR",{style:"currency",currency:"EUR"})
const at=(s:string)=>s==="Date inconnue"?s:new Date(s).toLocaleString("fr-FR",{timeZone:"Europe/Paris",dateStyle:"short",timeStyle:"short"})
const link=(v:string)=>v==="tous"?"/admin/scans":"/admin/traitement/"+v
const setStages=Object.keys(stages) as Stage[]
const bn="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
export default function Centre({initial,view="attente",lot="",openBlocked=false,period="",diagnostic=false}:{period?:string;diagnostic?:boolean;initial:Panel;view?:string;lot?:string;openBlocked?:boolean}){
 const [panel,set]=useState(initial),[tab,show]=useState(view),[batch,selectBatch]=useState(lot)
 const [dateFilter,filterDate]=useState(period),[aiFilter,filterAI]=useState("")
 const today=panel.today??parisDay(new Date())
 const [q,search]=useState(""),[edit,open]=useState<Entry|null>(null),[chosen,choose]=useState<string[]|null>(null)
 const [busy,lock]=useState(false),[notice,say]=useState(""),[notify,mail]=useState(false)
 const [visibilityOnly,filterVisibility]=useState(false)
 const [profiles,configure]=useState(initial.profiles)
 useEffect(()=>{set(initial);filterVisibility(false);show(view);selectBatch(lot);choose(null);configure(initial.profiles)
 },[initial,view,lot])
 useEffect(()=>{
   if(!openBlocked || view!=="bloque") return
   const first=firstBlocked(initial.rows.filter(r=>!lot||r.lot===lot))
   if(first)inspect(first)
 },[openBlocked,view,initial,lot])
 const rows=panel.rows
 useEffect(()=>{
  if(busy||edit||tab==="scanners"||!rows.some(r=>r.pending))return
  let alive=true
  const timer=setTimeout(async()=>{
    if(document.visibilityState!=="visible")return
    try{
      const response=await operate({action:"load"})
      if(alive&&response.panel)set(response.panel)
    }catch{if(alive)say("Actualisation indisponible. Rechargez la liste.")}
  },15000)
  return ()=>{alive=false;clearTimeout(timer)}
 },[rows,busy,edit,tab])
 const counts=(list:Entry[],k:Stage)=>list.filter(r=>grade(r).stage===k).length
 useEffect(()=>{
 const publish=()=>window.dispatchEvent(new CustomEvent("centre-counts",{detail:Object.fromEntries([["/admin/scans",rows.filter(isWaiting).length],...setStages.map(k=>[link(k),counts(rows,k)]),[link("lots"),new Set(rows.map(r=>r.lot)).size]])}))
 publish();window.addEventListener("centre-request",publish);return ()=>window.removeEventListener("centre-request",publish)
 },[rows])
 const dated=rows.filter(r=>(!dateFilter||windowFor(r,today)===dateFilter)&&(!batch||r.lot===batch)&&[r.label,r.company,r.ref,r.file,r.lot,r.category==="facture"?reviewDraft(r).ref:""].join(" ").toLowerCase().includes(q.trim().toLowerCase()))
 const scope=aiFilter?dated.filter(r=>isWaiting(r)&&evidence(r)===aiFilter):dated
 const list=scope.filter(r=>(!visibilityOnly||r.visible&&(!r.sent||r.accessMissing))&&(tab==="attente"?isWaiting(r):tab==="tous"||grade(r).stage===tab))
 const eligible=list.filter(r=>grade(r).stage==="pret")
 const waiting=scope.filter(isWaiting).length,ready=counts(scope,"pret")
 const suspended=scope.filter(r=>r.visible&&(!r.sent||r.accessMissing)).length
 const queue=exceptions(list)
 const current=edit?rows.find(r=>r.id===edit.id):undefined
 const following=queue.filter(r=>r.id!==edit?.id)
 const proposal=edit?.suggestion
 const draftFields=edit&&current?[
  !current.ref&&edit.ref&&edit.ref===proposal?.ref?"référence":"",
  current.amount==null&&edit.amount!=null&&edit.amount===proposal?.amount?"montant":"",
  !current.due&&edit.due&&edit.due===proposal?.due?"échéance":""
 ].filter(Boolean):[]
 const [guided,guide]=useState(false)
 function inspect(row:Entry,continuous=false){
  guide(continuous);open(reviewDraft(row));say("")
 }
 const picks=eligible.filter(r=>!chosen||chosen.includes(r.id)).slice(0,100)
 const batches=Array.from(new Set(rows.map(r=>r.lot)))
 const change=(v:string)=>{if(v==="tous"||v==="transmis")filterAI("");filterVisibility(false);mail(false);show(v);choose(null);say("")}
 async function run(cmd:Command){
  if(busy)return
  lock(true);say("")
  try{
   const res:Reply=await operate(cmd)
   if(res.error){say(res.error);return}
   if(res.draft&&edit){
    open(reviewDraft({...res.draft,company:edit.company,active:edit.active,ref:edit.ref,amount:edit.amount,due:edit.due}))
    return
   }
   if(res.panel)set(res.panel)
   if(cmd.action==="correct"&&guided&&res.panel){
    const future=new Set(following.map(r=>r.id))
    const next=exceptions(res.panel.rows.filter(r=>future.has(r.id)))[0]
    if(next){inspect(next,true);return}
    guide(false);show("pret")
   }
   say(res.message||(cmd.action==="load"?"Liste actualisée":"Modifications enregistrées"))
   choose(null);open(null);mail(false)
  }catch{say("Opération non confirmée. Rechargez la liste avant de réessayer.")}
  finally{lock(false)}
 }
 return <div className="mx-auto max-w-7xl space-y-4 pb-8">
 <div className="flex flex-wrap items-center justify-between gap-3">
 <div><p className="text-xs font-semibold uppercase tracking-widest text-slate-500">Traitement documentaire</p>
 <h1 className="mt-1 text-2xl font-bold tracking-tight">{tab==="lots"?"Historique des lots":tab==="scanners"?"Scanners":tab==="attente"?"À traiter":stages[tab as Stage]||"Tous les scans et imports"}</h1>
 {tab!=="lots"&&tab!=="scanners"&&<p className="mt-1 text-sm text-slate-600">{tab==="attente"?"Scans et imports prêts, à vérifier ou bloqués. Les transmissions terminées sont dans Transmis.":tab==="tous"?"Scans et imports, transmissions comprises.":stages[tab as Stage]+" · scans et imports"}</p>}</div>
 <div className="flex flex-wrap gap-2"><a className="btn-secondary" href={link("lots")}><History size={16}/>Lots</a><a className="btn-primary" href="/admin/scans/lot"><UploadCloud size={18}/>Importer des documents</a></div></div>
 {rows.some(r=>r.pending)&&<p className="text-sm text-slate-600">Classement en cours · actualisation automatique. <button className="underline" disabled={busy} onClick={()=>run({action:"load"})}>Actualiser</button></p>}
 {batch&&tab!=="lots"&&tab!=="scanners"&&<div className="flex flex-wrap items-center gap-2 text-sm"><span className="break-all">Lot · {batch}</span><a className="underline" href="/admin/traitement/lots">Voir tous les lots</a></div>}
 {notice&&<p role="status" className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-950">{notice}</p>}
 {tab==="scanners"?<section className="card space-y-4 p-5"><h2 className="font-semibold">Réception par e-mail</h2>
 <p className={panel.ai?"rounded-xl bg-indigo-50 p-4 text-sm text-indigo-950":"rounded-xl bg-amber-50 p-4 text-sm text-amber-900"}>{panel.ai?"OpenAI analyse automatiquement chaque nouveau scan reçu par e-mail, même sans profil. Le texte des PDF et les images des pages scannées sont envoyés pour analyse.":"OpenAI est indisponible. Les originaux sont conservés pour vérification manuelle."}</p>
 <p className="text-sm text-slate-600">Les profils servent à choisir le découpage. Les PDF multipages en mode automatique ou fixe attendent votre validation. Aucun document n’est transmis au client à la réception.</p>
 {profiles.map((p,i)=><fieldset key={i} disabled={!panel.canConfigure||busy} className="flex flex-wrap items-center gap-2 rounded-xl border p-3">
 <input aria-label="Nom du scanner" className="min-w-0 flex-1 rounded border p-2" placeholder="Nom" value={p.name} onChange={e=>configure(profiles.map((x,j)=>i===j?{...x,name:e.target.value}:x))}/>
 <input aria-label="Adresse du scanner" type="email" placeholder="scanner@entreprise.fr" className="min-w-0 flex-1 rounded border p-2" value={p.email} onChange={e=>configure(profiles.map((x,j)=>i===j?{...x,email:e.target.value}:x))}/>
 <select aria-label="Mode de découpage" className="max-w-full rounded border p-2" value={p.mode} onChange={e=>configure(profiles.map((x,j)=>i===j?{...x,mode:e.target.value as typeof p.mode}:x))}><option value="auto">Automatique</option><option value="unique">Un document</option><option value="fixe">Pages fixes</option></select>
 {p.mode==="fixe"&&<input type="number" aria-label="Pages par document" className="w-20 rounded border p-2" min="1" max="300" value={p.size} onChange={e=>configure(profiles.map((x,j)=>i===j?{...x,size:+e.target.value}:x))}/>}
 <button aria-label="Retirer ce scanner" onClick={()=>configure(profiles.filter((_,j)=>j!==i))}><X size={17}/></button></fieldset>)}
 {panel.canConfigure&&<div className="flex flex-wrap gap-3"><button className={bn} onClick={()=>configure([...profiles,{name:"",email:"",mode:"auto",size:4}])}>Ajouter un scanner</button><button className="btn-primary" disabled={busy||!profilesValid(profiles)} onClick={()=>run({action:"profiles",profiles})}>Enregistrer les réglages</button></div>}
 </section>
 :tab==="lots"?<><div className="space-y-3">{batches.map(id=>{
 const g=rows.filter(r=>r.lot===id)
 return <button key={id} onClick={()=>{selectBatch(id);change("tous")}} className="card flex w-full flex-wrap items-center justify-between gap-3 p-4 text-left"><span className="break-all font-semibold">{id}<span className="block text-xs font-normal text-slate-500">{at(g[0].received)} · {g.length} documents</span></span><span className="text-sm">{counts(g,"pret")} prêts · {counts(g,"verifier")} à vérifier · {counts(g,"bloque")} bloqués · {counts(g,"transmis")} transmis</span><ChevronRight size={17}/></button>
 })}</div><section className="card space-y-2 p-4 text-sm"><h2 className="font-bold">Journal des opérations</h2>{panel.events.length?panel.events.map((e,i)=><p key={i}>{e}</p>):"Aucune opération enregistrée."}</section></>
 :<>
 <div className="flex flex-wrap items-center gap-2 text-sm">
  <label className="font-medium">Réception <select className="ml-1 rounded-lg border p-2" value={dateFilter} onChange={e=>{filterDate(e.target.value);selectBatch("");change("attente")}}>
   <option value="">Toutes dates</option><option value="jour">Aujourd’hui</option><option value="avant">Jours précédents</option>
  </select></label>
  {aiFilter&&<button className={bn} onClick={()=>{filterAI("");change("attente")}}>{evidenceLabels[aiFilter as keyof typeof evidenceLabels]} ×</button>}
  {(dateFilter||aiFilter||batch||q||visibilityOnly)&&<button className="font-medium text-brand-700 underline" onClick={()=>{filterAI("");filterDate("");search("");selectBatch("");change("attente")}}>Effacer les filtres</button>}
 </div>
 <Diagnostic panel={panel} rows={dated} date={today} opened={diagnostic} filter={aiFilter} change={f=>{filterAI(f);change("attente")}} inspect={inspect}/>
 <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">{setStages.map((k,i)=>{
 const Icon=[CheckCircle2,AlertTriangle,LockKeyhole,Send][i]
 return <button aria-pressed={tab===k} key={k} className={"rounded-xl border bg-white p-3 text-left shadow-sm "+(tab===k?"border-blue-600 ring-1 ring-blue-600":"border-slate-200")} onClick={()=>change(tab===k?"attente":k)}><div className="flex items-center justify-between"><strong className="text-2xl">{counts(scope,k)}</strong><span className={"rounded-lg p-2 "+badges[k]}><Icon size={18}/></span></div><p className="mt-1 text-sm font-medium">{stages[k]}</p></button>
 })}</div>
 <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-slate-600">
   <span><strong className="text-slate-900">{waiting?(ready>0&&ready*100<waiting?"< 1 %":Math.round(ready*100/waiting)+" %"):"—"}</strong> prêts · {ready} sur {waiting} documents en attente</span>
   {(visibilityOnly||suspended>0)&&<button className="font-medium text-red-800 underline" onClick={()=>{change("bloque");filterVisibility(!visibilityOnly)}}>{visibilityOnly?"Afficher tous les blocages":suspended+" accès suspendu"+(suspended>1?"s":"")+" · vérifier la visibilité"}</button>}
 </div>
 {queue.length>0&&<div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
 <span><strong>{queue.length} dossier{queue.length>1?"s":""} à contrôler</strong> · Les urgences passent en premier. Les corrections restent masquées.</span>
 <button className={bn} onClick={()=>inspect(queue[0],true)}>Vérifier à la suite →</button></div>}
 <div className="card overflow-hidden">
 <div className="flex flex-wrap items-center gap-2 border-b p-3">
 <button aria-pressed={tab==="attente"} className={tab==="attente"?"btn-primary":bn} onClick={()=>change("attente")}>À traiter ({waiting})</button>
 <button aria-pressed={tab==="tous"} className={tab==="tous"?"btn-primary":bn} onClick={()=>change("tous")}>Tous ({scope.length})</button>
 <label className="flex w-full min-w-0 items-center gap-2 rounded-lg border px-3 sm:w-auto sm:min-w-48 sm:flex-1"><Search size={16}/><input className="min-w-0 flex-1 border-0 py-2 text-sm" aria-label="Rechercher une société ou une référence" placeholder="Société, référence…" value={q} onChange={e=>{search(e.target.value);choose(null)}}/></label>
 <select aria-label="Lot" value={batch} className="max-w-full rounded-lg border p-2 text-sm sm:max-w-52" onChange={e=>{selectBatch(e.target.value);choose(null)}}><option value="">Tous les lots</option>{batches.map(b=><option key={b}>{b}</option>)}</select></div>
 {eligible.length>0&&<div className="flex flex-wrap items-center justify-between gap-3 bg-blue-50 p-3 text-sm"><label><input type="checkbox" checked={picks.length===Math.min(eligible.length,100)} onChange={e=>choose(e.target.checked?null:[])}/> {picks.length} prêts sélectionnés {eligible.length>100?"· 100 maximum par validation":""}</label>
 <button className="btn-primary" disabled={!picks.length||busy} onClick={()=>run({action:"send",items:picks,confirmed:true,notify})}>{busy?"En cours…":"Valider et transmettre ("+picks.length+")"} <ArrowRight size={16}/></button>
 <div className="w-full space-y-2"><p className="font-medium">Accès au portail dès validation · {grouped(picks).map(([name,g])=>name+" ("+g.length+")"+(notify&&!panel.contacts.includes(name)?" · sans e-mail":"")).join(" / ")}</p>
 <label><input type="checkbox" checked={notify} onChange={e=>mail(e.target.checked)}/> Notifier les entreprises · un récapitulatif à 18 h (Paris), urgences immédiates</label>{notify&&<p className="text-xs">Après 18 h, les documents ordinaires passent au lendemain. Échéance dépassée ou dans les 3 jours · alerte séparée, sans doublon dans le récapitulatif.</p>}</div></div>}
 {list.length===0&&<p className="p-8 text-center text-slate-500">{tab==="bloque"?"Aucun blocage dans cette vue.":tab==="attente"?"Aucun document en attente dans cette vue.":"Aucun document dans cette vue."}</p>}
 {list.map(r=>{const {stage,reason}=grade(r)
 const display=r.category==="facture"?reviewDraft(r):r
 const proposed=display.ref!==r.ref||display.amount!==r.amount||display.due!==r.due
 return <div key={r.id} className="flex flex-wrap items-center gap-3 border-b p-4 text-sm last:border-0">
 <input type="checkbox" aria-label={"Sélection "+(display.ref||r.file)} disabled={busy||stage!=="pret"||picks.length>=100&&!picks.some(x=>x.id===r.id)} checked={picks.some(x=>x.id===r.id)} onChange={e=>choose(e.target.checked?[...picks.map(x=>x.id),r.id]:picks.filter(x=>x.id!==r.id).map(x=>x.id))}/>
 <div className="min-w-36 flex-1"><strong className="block break-words">{r.label}{r.urgent&&!r.sent&&<span className="ml-1 text-xs text-red-700">Échéance proche ou dépassée</span>}</strong><p className="break-all text-xs text-slate-500">{display.ref||r.file}{proposed?" · à confirmer":""} · {at(r.received).split(" ")[0]}</p></div>
 <div className="min-w-32 flex-1"><p className="break-words font-medium">{r.category==="facture"&&!r.active&&!r.sent?"À identifier":r.company||"À identifier"}</p><p className="text-xs text-slate-500">{money(display.amount)} {display.due&&" · "+display.due}</p></div>
 <div className="min-w-40 flex-1"><span className={"rounded-full px-2 py-1 text-xs font-semibold "+badges[stage]}>{stage==="pret"?"Prêt":stage==="transmis"?"Transmis":stage==="bloque"?"Bloqué":"À vérifier"}</span><p className="mt-1 text-xs text-slate-500">{reason}</p>{(aiFilter||diagnostic)&&isWaiting(r)&&<p className="mt-1 text-xs text-slate-600">{evidenceLabels[evidence(r)]}</p>}</div>
 {r.kind==="scan"&&r.review.includes("/lot")?<a className="btn-secondary" href={r.review}>Découper</a>:<button className={bn} onClick={()=>inspect(r)}>{stage==="verifier"||r.conflict&&!r.sent&&!r.visible&&!r.duplicate&&!r.verified?"Corriger":"Détails"}</button>}</div>})}</div>
 <p className="text-xs text-slate-500">Seuls les documents prêts de la vue active sont présélectionnés. Les autres restent exclus. {<a className="underline" href="/admin/scans?classique=1">Classement manuel et scans bruts</a>}</p>
 </>}
 {edit&&<ReviewDialog key={edit.id+"-"+edit.source} entry={edit} received={at(edit.received)}
   remaining={guided?following.length+1:undefined} busy={busy} close={()=>open(null)}>
 {notice&&<p role="alert" className="text-red-700">{notice}</p>}
 <p className="text-sm">{grade(current??edit).reason} · {edit.visible&&edit.sent&&!edit.accessMissing?"Portail visible":"Portail masqué"}</p>
 {edit.confirmedAt&&<p className="text-sm">Contrôle du {at(edit.confirmedAt)}</p>}
 {edit.conflict&&!edit.verified&&!edit.sent?<p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-800">Identité contradictoire. Vérifiez le destinataire sur l’original avant de choisir une entreprise.</p>:edit.ai&&!edit.conflict&&<div className="space-y-2 rounded-xl border border-indigo-100 bg-indigo-50 p-3 text-sm text-indigo-950">
 <strong>{edit.aiAgrees?"Analyse concordante":"Proposition à vérifier"}</strong>
 <p className="break-words">{edit.ai}</p>
 {draftFields.length>0&&<p className="font-semibold">Prérempli par OpenAI · {draftFields.join(", ")}. À confirmer.</p>}
 {proposal?.company&&proposal.company!==edit.company&&<p>Destinataire suggéré · {proposal.company}. Sélection manuelle requise.</p>}
 </div>}
 {panel.ai&&current&&grade(current).stage==="verifier"&&current.kind!=="scan"&&!current.pending&&(!edit.ai||edit.ai.includes("indisponible"))&&
 <button className={bn} disabled={busy} onClick={()=>run({action:"assist",items:[current],confirmed:true})}>{busy?"Analyse en cours…":"Analyser avec OpenAI · texte ou original"}</button>}
 {edit.sent?<p>Transmission du {at(edit.sent)} par {edit.actor||"Administrateur"} · {edit.notification||"Notification non renseignée"}</p>:edit.kind!=="scan"&&!edit.duplicate&&!edit.pending&&!edit.visible&&edit.complete&&!edit.error?<fieldset disabled={busy} className="space-y-3">
 <label className="block text-sm">Destinataire<select className="mt-1 block w-full rounded border p-2" value={edit.active?edit.company:""} onChange={e=>{open({...edit,company:e.target.value,active:panel.clients.includes(e.target.value)})}}><option value="">Choisir une entreprise</option>{panel.clients.map(c=><option key={c}>{c}</option>)}</select></label>
 <label className="block text-sm">Référence {needsReference(edit)?"requise":"facultative"}<input className="mt-1 block w-full rounded border p-2" value={edit.ref} maxLength={100} onChange={e=>{open({...edit,ref:e.target.value})}}/></label>
 <div className="scan-amount"><label className="text-sm">Montant (€) {edit.needsAmount?"requis":"facultatif"}<input className="mt-1 block w-full rounded border p-2" type="number" step=".01" min="0" value={edit.amount??""} onChange={e=>{open({...edit,amount:e.target.value?Number(e.target.value):null})}}/></label>
 <label className="text-sm">Échéance<input className="mt-1 block w-full rounded border p-2" placeholder="JJ/MM/AAAA" value={edit.due||""} onChange={e=>{open({...edit,due:e.target.value})}}/></label></div>
 <p className="text-xs text-slate-600">Confirmez le document et son destinataire. Le portail reste masqué jusqu’à la transmission collective.</p>
 {grade({...edit,verified:true}).stage!=="pret"&&<p className="text-sm text-amber-900">{grade({...edit,verified:true}).reason}</p>}
 <button className="btn-primary" disabled={busy||grade({...edit,verified:true}).stage!=="pret"} onClick={()=>run({action:"correct",items:[edit],confirmed:true})}>{guided&&following.length?"Confirmer et passer au suivant":"Confirmer et classer prêt"}</button>
 </fieldset>:<p className="text-sm">Transmission exclue. Vérifiez le dossier source avant toute nouvelle action.</p>}
 {<a href={edit.review} className="block text-sm font-medium text-blue-700 underline">Ouvrir la fiche complète</a>}
 </ReviewDialog>}
 </div>
}

