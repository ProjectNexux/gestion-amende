"use client"
import {useState,useEffect} from "react"
import {boundaries,nearlyBlank,movePage,markers,type PagePlan} from "@/lib/page-plan"
import {uploadDocument} from "@/lib/upload-document-client"
import {recipientWarning} from "@/lib/centre/rules"
import Link from "next/link"
type Insight={page:number;start:boolean;ref:string;company:string;type:string;issuer:string;amount:string;due:string;warning:string;action:string;plate:string;discount:string;siret:string}
type Preview={insights:Insight[];comments:string[];blanks:number[];file:File;thumbs:string[];plan:PagePlan;unreadable:boolean;result?:string;done?:boolean}
async function preview(file:File,every:number,ai:boolean,received?:Insight[]){
 const blanks:number[]=[],comments:string[]=[];const thumbs:string[]=[], texts:string[]=[]
 if(!file.size||file.size>25*1024*1024||!["image/png","image/jpeg","application/pdf"].includes(file.type))throw Error(file.name+" · PDF, JPG ou PNG de 25 Mo maximum.")
 if(file.type==="application/pdf"){
  const pdf=await import("pdfjs-dist")
  pdf.GlobalWorkerOptions.workerSrc="/pdf.worker.min.mjs"
  const doc=await pdf.getDocument({data:await file.arrayBuffer(),isEvalSupported:false}).promise
  try{
   if(doc.numPages>500)throw Error("500 pages maximum par PDF pour la prévisualisation.")
   for(let i=1;i<=doc.numPages;i++){
    const page=await doc.getPage(i)
    const base=page.getViewport({scale:1})
    const view=page.getViewport({scale:720/Math.max(base.width,base.height)})
    const canvas=document.createElement("canvas")
    canvas.width=view.width;canvas.height=view.height
    await page.render({canvasContext:canvas.getContext("2d")!,viewport:view}).promise
    if(nearlyBlank(canvas.getContext('2d')!.getImageData(0,0,canvas.width,canvas.height).data))blanks.push(i-1);thumbs.push(canvas.toDataURL("image/jpeg",.83))
    const text=await page.getTextContent()
    texts.push(text.items.map(t=>"str" in t?t.str:"").join(" "))
    page.cleanup()
   }
  }finally{await doc.destroy()}
 }else{
  const bitmap=await createImageBitmap(file)
  const canvas=document.createElement("canvas")
  const scale=720/Math.max(bitmap.width,bitmap.height)
  canvas.width=bitmap.width*scale;canvas.height=bitmap.height*scale
  canvas.getContext("2d")!.drawImage(bitmap,0,0,canvas.width,canvas.height)
  bitmap.close();thumbs.push(canvas.toDataURL("image/jpeg",.83));texts.push("")
 }
 let starts=every<0?[0]:boundaries(texts,every)

 const evidence=texts.map(markers)
 for(let i=1;i<texts.length;i++){
  const p=evidence[i-1],q=evidence[i]
  if((p.ref&&q.ref&&p.ref!==q.ref)||(p.company&&q.company&&p.company!==q.company)){
   comments.push("Page "+(i+1)+" · changement de référence ou de destinataire")
   if(every===0&&!starts.includes(i))starts.push(i)
  }
 }
 const insights:Insight[]=[]
 if(ai){
  try{
   const proposed:number[]=[0]
   const digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",await file.arrayBuffer())),b=>b.toString(16).padStart(2,"0")).join("")

   if(received?.length===texts.length)insights.push(...received)
   else for(let i=0;i<texts.length;i+=7){
    const from=i?i-1:0
    const pages=texts.slice(from,i+7).map((text,j)=>({page:from+j+1,text,...(text.trim().length<80?{image:thumbs[from+j]}:{})}))
    const r=await fetch("/api/documents/analyse",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({confirmed:true,pages,file:digest})})
    if(!r.ok)throw Error((await r.json()).error||"Analyse indisponible")
    const out=await r.json()
    insights.push(...out.pages.slice(i?1:0))
   }
   for(const p of insights){
    if(p.start&&p.page>1)proposed.push(p.page-1)
   }
   if(every===0)starts=[...new Set([...proposed,...starts])]
  }catch(error){insights.length=0;comments.push("IA indisponible · "+(error instanceof Error?error.message:"Erreur")+" · vérifiez la proposition locale.")}
 }
 starts.sort((a,b)=>a-b)
 return {insights,comments,blanks,file,thumbs,unreadable:!every&&texts.length>1&&texts.some(t=>t.trim().length<10),plan:{count:texts.length,starts,turns:texts.map(()=>0)}}
}
export default function BatchImport({scan,ai=false}:{scan?:string;ai?:boolean}){
 const [version,versionSet]=useState("")
 const [mailPreview,setMailPreview]=useState<Insight[]>([])
 const [past,keep]=useState<{index:number;plan:PagePlan}[]>([])
 useEffect(()=>{
  if(!scan)return
  setMailPreview([])
  setBusy("Chargement du scan")
  Promise.all([fetch("/api/documents/review-split?id="+encodeURIComponent(scan)),fetch("/api/scan-email/"+encodeURIComponent(scan))]).then(async([meta,file])=>{
   if(!meta.ok||!file.ok)throw Error()
   const info=await meta.json()
   setMailPreview(info.insights??[])
   setFiles([new File([await file.blob()],info.name,{type:"application/pdf"})])
   setMode(info.mode==="fixe"?"fixed":"auto");setSize(info.size||4);versionSet(info.version)
  }).catch(()=>setError("Scan indisponible ou déjà validé.")).finally(()=>setBusy(""))
 },[scan])
 const [files,setFiles]=useState<File[]>([]),[mode,setMode]=useState("auto"),[size,setSize]=useState(4)
 const [items,setItems]=useState<Preview[]>([]),[busy,setBusy]=useState(""),[error,setError]=useState(""),[zoom,setZoom]=useState<[string,number]|null>(null)
 const [approved,approve]=useState(false)
 const [lot,setLot]=useState("")
 const done=items.length>0&&items.every(i=>i.done)
 useEffect(()=>{if(!busy)return;const warn=(e:BeforeUnloadEvent)=>e.preventDefault();window.addEventListener("beforeunload",warn);return()=>window.removeEventListener("beforeunload",warn)},[busy])
 const cannotPrepare=!!busy||!files.length||mode==="fixed"&&(!Number.isInteger(size)||size<1||size>300)
 async function prepare(consent:boolean){
  if(cannotPrepare)return
  setError("");approve(false);keep([]);setLot(crypto.randomUUID())
  const previews:Preview[]=[]
  try{
   for(const file of files){if(file.size>25*1024*1024||!["image/png","image/jpeg","application/pdf"].includes(file.type))throw Error("Fichier incompatible ou supérieur à 25 Mo.");setBusy("Lecture de "+file.name);previews.push(await preview(file,mode==="auto"?0:mode==="one"?-1:size,ai&&consent,scan?mailPreview:undefined))}
   setItems(previews)
  }catch(e){setError(e instanceof Error?e.message:"Impossible de lire ce lot.")}
  finally{setBusy("")}
 }
 function edit(index:number,plan:PagePlan){
  if(busy)return;keep([...past,{index,plan:items[index].plan}]);approve(false);setItems(items.map((item,i)=>index===i?{...item,plan,result:undefined}:item))
 }
 async function submit(){
  if(!approved||busy)return
  const next=items.slice()
  for(const [i,item] of items.entries()){
   if(item.done)continue
   setBusy("Enregistrement de "+item.file.name)
   try{
    const split=item.plan.starts.length>1||item.plan.turns.some(Boolean)||item.plan.order?.some((v,i)=>v!==i)
    const res=scan?await fetch("/api/documents/review-split",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:scan,version,plan:item.plan,confirmed:true,insights:item.insights})}):await uploadDocument(item.file,true,split?item.plan:undefined,lot,approved,item.insights)
    const data=await res.json();if(scan)setLot(data.lot||"")
    if(!res.ok||(!data.id&&!data.duplicateFile))throw Error(data.error||"Vérifiez le résultat dans la file À traiter.")
    next[i]={...item,done:true,result:data.duplicateFile?"Déjà importé · aucune copie ajoutée":"Enregistré · classement en cours"}
   }catch(e){next[i]={...item,result:e instanceof Error?e.message:"Import non confirmé"}}
   setItems(next.slice())
  }
  approve(false);setBusy("")
 }
 return <div className="mx-auto max-w-6xl space-y-5 pb-12">
 <Link href="/admin/scans" className="text-sm text-brand-700">← À traiter</Link>
 <h1 className="text-2xl font-semibold">Importer des documents</h1>
 {!items.length?<fieldset disabled={!!busy} className="card min-w-0 space-y-4 p-4 sm:p-5">
 {!scan&&<label className="block cursor-pointer rounded-xl border-2 border-dashed p-6 text-center" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();if(!busy)setFiles([...files,...Array.from(e.dataTransfer.files)])}}>
 Déposez vos fichiers PDF, JPG ou PNG · 25 Mo par fichier
 <input className="mx-auto mt-3 block max-w-full" type="file" multiple accept=".pdf,.jpg,.jpeg,.png" onChange={e=>{setFiles([...files,...Array.from(e.target.files??[])]);e.target.value=""}}/></label>}
 {files.map((f,i)=><div key={i} className="flex justify-between gap-2 text-sm"><span className="break-all">{f.name}</span>{!scan&&<button onClick={()=>setFiles(files.filter((_,k)=>i!==k))}>Retirer</button>}</div>)}
 <div className="flex flex-wrap gap-2">{[["one","Un document par fichier"],["fixed","Découpage régulier"],["auto","Découpage automatique"]].map(([k,label])=><button key={k} aria-pressed={mode===k} className={mode===k?"btn-primary":"btn-secondary"} onClick={()=>setMode(k)}>{label}</button>)}</div>
 {mode==="fixed"&&<div className="flex flex-wrap items-center gap-2">Pages par document {[1,2,4,6,8].map(n=><button key={n} className={size===n?"btn-primary":"btn-secondary"} onClick={()=>setSize(n)}>{n}</button>)}<input aria-label="Nombre personnalisé" className="w-20 rounded border p-2" type="number" min="1" max="300" value={size} onChange={e=>setSize(Number(e.target.value))}/></div>}
 <p className="text-sm text-slate-600">Analyse locale de la pagination et des en-têtes PDF. Pour les scans sans texte, placez les séparations dans l’aperçu. Jusqu’à 500 pages et 200 documents par PDF.</p>
 {!ai&&<p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600">Analyse locale · OpenAI non configuré. Aucune page envoyée au service.</p>}
 {ai&&<p className="rounded-xl bg-indigo-50 p-3 text-sm text-indigo-950">Avec OpenAI, le texte des pages et les images peu lisibles sont envoyés pour proposer les séparations, le destinataire, les références, les montants et les échéances. Vous gardez la main sur chaque envoi au client.</p>}
 {error&&<p role="alert">{error}</p>}
 <div className="flex flex-wrap gap-3">
 {ai&&<button className="btn-primary" disabled={cannotPrepare} onClick={()=>prepare(true)}>{mailPreview.length?"Voir l’analyse OpenAI reçue et vérifier les pages":"Analyser avec OpenAI et prévisualiser"}</button>}
 <button className={ai?"btn-secondary":"btn-primary"} disabled={cannotPrepare} onClick={()=>prepare(false)}>{ai?"Prévisualiser sans OpenAI":"Prévisualiser le lot"}</button>
 </div>
 </fieldset>:<>
 <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm">Glissez une page sur une autre pour la déplacer. Aucune page ne sera supprimée.</p><button className="btn-secondary" disabled={!past.length||!!busy||items.some(x=>x.done)} onClick={()=>{const last=past[past.length-1];edit(last.index,last.plan);keep(past.slice(0,-1))}}>Annuler la modification</button></div>
 {items.length>0&&<p className="font-semibold">{items.length} fichier{items.length>1?"s":""} · Pages conservées · {items.reduce((a,i)=>a+i.plan.count,0)} · Documents · {items.reduce((a,i)=>a+i.plan.starts.length,0)}</p>}
 {items.map(({file,thumbs,plan,insights,comments,blanks,unreadable,result,done},index)=><section key={index} className="card space-y-3 p-4">
 <h2 className="break-all font-semibold">{file.name} · {thumbs.length} page{thumbs.length>1?"s":""} · {plan.starts.length} document{plan.starts.length>1?"s":""}</h2>
 {insights.length>0&&<p className="text-sm text-indigo-800">OpenAI · {insights.length} {insights.length===1?"page analysée":"pages analysées"}. Les propositions suivront le découpage validé.</p>}{plan.starts.length>200&&<p role="alert">Plus de 200 documents. Regroupez les pages ou divisez le fichier.</p>}{result&&<p role="status" className={done?"text-emerald-700":"text-red-700"}>{result}</p>}
 {!done&&<>
 {blanks.length>0&&<p className="text-amber-800">Pages potentiellement blanches conservées · {blanks.map(n=>n+1).join(", ")}</p>}
 {comments.map((c,i)=><p key={i} className="text-sm text-indigo-800">{c}</p>)}
 {unreadable&&<p className="text-amber-800">Texte insuffisant sur certaines pages. Vérifiez les séparations manuellement.</p>}
 {mode==="fixed"&&thumbs.length%size!==0&&<p className="text-amber-800">Dernier groupe de {thumbs.length%size} page(s) au lieu de {size}. Toutes les pages sont conservées.</p>}
 {plan.starts.map((start,k)=><fieldset disabled={!!busy} className="rounded-xl border p-3" key={start}>
 <legend className="px-2 text-sm font-semibold">Document {k+1} · pages {start+1} à {plan.starts[k+1]??thumbs.length}</legend>
 {insights.filter(p=>{const n=plan.order?plan.order.indexOf(p.page-1):p.page-1;return n>=start&&n<(plan.starts[k+1]??thumbs.length)&&(n===start||p.start||p.warning)}).map(p=>{
   const uncertain=recipientWarning(p.warning)
   const identity=uncertain?["Destinataire à vérifier"]:[p.company||"Destinataire à vérifier",p.siret]
   return <p className={`mb-2 text-sm font-medium ${uncertain?"text-amber-900":"text-indigo-800"}`} key={p.page}>P. {p.page} · {[p.type||"Nature inconnue",...identity,p.issuer,p.ref,p.plate,p.amount&&p.amount+" €",p.discount&&"Minoré "+p.discount+" €",p.due,p.action,p.warning].filter(Boolean).join(" · ")}</p>
 })}
 {start>0&&<button className="btn-secondary" onClick={()=>edit(index,{...plan,starts:plan.starts.filter(n=>n!==start)})}>Fusionner avec le précédent</button>}
 <div className="flex flex-wrap gap-4">{(plan.order??thumbs.map((_,n)=>n)).map(n=>thumbs[n]).slice(start,plan.starts[k+1]).map((src,j)=>{
 const n=start+j
 const original=plan.order?.[n]??n
 return <div key={n} draggable={!busy} onDragStart={e=>e.dataTransfer.setData("application/x-page",index+":"+n)} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();const [f,k]=e.dataTransfer.getData("application/x-page").split(":");if(f===String(index)&&/^\d+$/.test(k)&&+k<plan.count)edit(index,movePage(plan,+k,n))}} className="w-36 space-y-1 text-xs"><button className="block w-full" onClick={()=>setZoom([src,plan.turns[n]])}><img src={src} style={{transform:"rotate("+plan.turns[n]+"deg)"}} className="h-36 w-full object-contain" alt={"Agrandir la page "+(n+1)}/>Page {original+1}{blanks.includes(original)?" · Blanche ?":""}</button>
 {file.type==="application/pdf"&&<button className="block text-brand-700" onClick={()=>edit(index,{...plan,turns:plan.turns.map((t,i)=>i===n?(t+90)%360:t)})}>Pivoter</button>}
 {j>0&&<button className="text-brand-700" onClick={()=>edit(index,{...plan,starts:[...plan.starts,n].sort((a,b)=>a-b)})}>Séparer ici</button>}</div>
 })}</div></fieldset>)}</>}</section>)}
 {done?<div className="card space-y-3 p-4"><p>Import terminé. Le classement peut prendre quelques minutes. Aucun document transmis.</p><Link className="btn-primary" href="/admin/scans">À traiter</Link> <Link className="btn-secondary" href={lot?"/admin/traitement/tous?lot="+lot:"/admin/scans"}>Validation collective</Link></div>:<div className="card space-y-3 p-4">
 <label className="block"><input type="checkbox" disabled={!!busy} checked={approved} onChange={e=>approve(e.target.checked)}/> J’ai vérifié toutes les pages et les séparations. Je valide l’import sans transmission au client.</label>
 <button className="btn-primary" disabled={!approved||!!busy||items.some(i=>i.plan.starts.length>200)} onClick={submit}>Valider le découpage et importer</button>
 {!items.some(i=>i.done)&&<button disabled={!!busy} className="btn-secondary" onClick={()=>setItems([])}>Modifier le lot</button>}</div>}
 </>}
 {busy&&<p role="status">{busy}… Gardez cette page ouverte.</p>}
 {zoom&&<button className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-black/80 text-white" onClick={()=>setZoom(null)}><img alt="Aperçu de la page" className="max-h-[80vh] max-w-[90vw]" style={{transform:"rotate("+zoom[1]+"deg)"}} src={zoom[0]}/>Fermer</button>}
 </div>
}
