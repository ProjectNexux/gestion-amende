import {parisDay} from "@/lib/dashboard-metrics"
import {scanKey} from "./worklist"
import {transmissionAddress} from "./daily"
import {aiConfigured} from "./analyse"
import {prisma} from "@/lib/prisma"
import {requireOrganizationId,getCurrentOrgRole,getVisibleSocieteFilter} from "@/lib/org-scope"
import {isAdminSession} from "@/lib/auth"
import {getDocumentInbox,documentData,reviewHref} from "@/lib/document-inbox"
import {checkHistory,urgent,markDuplicates,type Profile,type Entry,type Panel} from "./rules"

const parse=(s?:string|null)=>{try{return JSON.parse(s||"{}")}catch{return {}}}
const str=(v:unknown)=>typeof v==="string"?v.trim():""
export async function scannerProfiles(org:string):Promise<Profile[]>{
 const p=await prisma.organizationAudit.findFirst({where:{organizationId:org,action:"scanner_profiles"},orderBy:{createdAt:"desc"},select:{details:true}})
 const profiles=parse(p?.details)
 return Array.isArray(profiles)?profiles:[]
}
export async function loadCentre(existing?:Awaited<ReturnType<typeof getDocumentInbox>>):Promise<Panel>{
 if(!await isAdminSession())throw Error("Accès refusé")
 const org=await requireOrganizationId(),scope=await getVisibleSocieteFilter()
 const [inbox,scans,profiles,records,role,companies]=await Promise.all([
 existing??getDocumentInbox(scope),
 prisma.emailScan.findMany({where:{...scope,status:{not:"bundle_original"}},select:{id:true,societe:true,subject:true,messageId:true,status:true,origine:true,errorMessage:true,fileName:true,fileSize:true,fileHash:true,receivedAt:true,updatedAt:true,contraventionId:true,courrierId:true,parsedData:true,fromAddress:true},orderBy:{receivedAt:"desc"}}),
 existing?[]:scannerProfiles(org),
 prisma.organizationAudit.findMany({where:{organizationId:org,action:{in:["centre_review","centre_delivery","centre_email","centre_pending","centre_claim"]}},orderBy:{createdAt:"desc"},select:{details:true,action:true,createdAt:true,acteur:true}}),
 existing?null:getCurrentOrgRole(),
 prisma.societe.findMany({where:{organizationId:org,nom:scope.societe,isOrganizationHome:false,disabledAt:null,archivedAt:null},select:{nom:true,emailTransmission:true}})
 ])
 const active=new Set(companies.map(c=>c.nom)),history=records.map(r=>({...r,meta:parse(r.details)}))
 const indexed=new Map(inbox.rows.map(r=>[r.id,r]))
 const infos=new Map(inbox.courriers.map(c=>[c.id,documentData(c.data)]))
 const fines=await prisma.contravention.findMany({where:{...scope,id:{in:scans.flatMap(s=>s.contraventionId?[s.contraventionId]:[])}},select:{id:true,numAvis:true,montantAmende:true,dateLimitePaiement:true,transmissionClient:true}})
 const pv=new Map(fines.map(f=>[f.id,f]))
 const archives=await prisma.emailScan.findMany({where:{...scope,status:"bundle_original"},select:{id:true,parsedData:true,societe:true}})
 const originals=new Map(archives.map(a=>[a.id,a]))
 const hashes=new Map<string,Set<string>>()
 for(const s of scans){
  const id=s.contraventionId||s.courrierId
  if(!id||!s.fileHash)continue
  if(!hashes.has(s.fileHash))hashes.set(s.fileHash,new Set())
  hashes.get(s.fileHash)!.add(id)
 }
 const repeated=new Set([...hashes.values()].filter(set=>set.size>1).flatMap(set=>[...set]))
 const rows:Entry[]=[],seen=new Set<string>()
 const reviews=new Map<string,typeof history[number]>(),mails=new Map<string,typeof history[number]>()
 for(const e of history){
   if(e.action==="centre_review"&&e.meta?.id&&!reviews.has(e.meta.id))reviews.set(e.meta.id,e)
   if(["centre_email","centre_pending","centre_claim"].includes(e.action)&&Array.isArray(e.meta?.ids))for(const id of e.meta.ids)if(!mails.has(id))mails.set(id,e)
 }
 for(const s of scans){
  const id=scanKey(s),r=indexed.get(id),f=pv.get(id)
  if(seen.has(id))continue
  seen.add(id)
  const data=infos.get(id)??{},parsed=parse(s.parsedData)??{},rec=documentData(parsed.centreAdvice??(parsed.societeRecognition?.advice?parsed.societeRecognition:data.societeRecognition??parsed.societeRecognition))
  const delivery=r?.delivery,trans=documentData(f?.transmissionClient??data.transmissionClient)
  const suggestion=documentData(rec.suggestion)
  const company=r?.societe??"",version=(r?.modified??s.updatedAt).toISOString()
  const check=reviews.get(id)?.meta?.version===version?reviews.get(id):undefined
  const mail=mails.get(id)
  const amount=f?.montantAmende??data.montant??data.montantDu
  const due=f?.dateLimitePaiement||str(data.echeance)||str(data.dateEcheance)
  const ref=f?.numAvis||str(data.reference)||str(data.referenceAssureur)
  const agrees=rec.agrees===true&&(!suggestion.company||suggestion.company===company)
    &&(!suggestion.ref||str(suggestion.ref).toLowerCase()===ref.toLowerCase())
    &&(suggestion.amount==null||suggestion.amount===amount)&&(!suggestion.due||suggestion.due===due)
  const lot=s.messageId.match(/^lot-([a-f0-9-]{36})-/)?.[1]??("Réception "+s.receivedAt.toLocaleDateString("fr-FR",{timeZone:"Europe/Paris"}))
  const split=s.status==="review_split"
  const source=/^Original ([a-z0-9-]+) · pages (\d+) à (\d+)$/i.exec(s.subject||"")
  const archive=source&&originals.get(source[1])
  const plan=archive&&parse(archive.parsedData)
  const pages=source&&archive&&archive.societe===s.societe&&plan&&+source[2]>0&&+source[3]>=+source[2]&&+source[3]<=Math.min(500,plan.count)?Array.from({length:+source[3]-+source[2]+1},(_,j)=>(plan.order?.[+source[2]-1+j]??(+source[2]-1+j))+1).join(", "):undefined
  rows.push({id,original:pages&&archive?"/api/scan-email/"+archive.id:undefined,pages,source:s.id,kind:r?.kind??"scan",company:company||"",active:active.has(company),version,received:s.receivedAt.toISOString(),lot,
    label:split?"Découpage à valider":r?.title||"Scan reçu",ref,file:s.fileName,
    category:r?.category,duplicate:repeated.has(id),
    accessMissing:!!delivery?.sent&&delivery.visible&&!delivery.explicit,
    origin:s.origine==="email"?"mail":s.origine==="manuel"?"manuel":undefined,
    readable:typeof rec.readable==="boolean"?rec.readable:undefined,
    hasPreview:[parsed?.preview,parsed?.mailPreview].some(p=>Array.isArray(p)&&p.length>0),
    analysisFailed:s.status==="review_split"&&!!s.errorMessage?.startsWith("Analyse indisponible"),
    ai:str(rec.advice),aiAgrees:agrees,
    suggestion:{company:active.has(str(suggestion.company))?str(suggestion.company):undefined,ref:str(suggestion.ref)||undefined,amount:typeof suggestion.amount==="number"?suggestion.amount:undefined,due:str(suggestion.due)||undefined},
    reviewReason:data.invoiceReview&&active.has(company)?"Facture à confirmer":rec.readable===false?"Lisibilité à confirmer":r?.category==="document"&&rec.readable!==true?"Contenu du courrier à confirmer":undefined,
    method:str(rec.method),verified:!!check,confirmedAt:check?.createdAt.toISOString(),visible:!!delivery?.visible,
    complete:s.fileSize>0&&s.status==="created"&&!!r&&(!r.incomplete||!!f),
    sent:delivery?.sent?delivery.sentAt||"Date inconnue":undefined,actor:str(trans.transmisPar),
    notification:mail?.meta?.label,amount:typeof amount==="number"?amount:null,needsAmount:!!f||["facture","impot","mise_en_demeure","retard_paiement"].includes(r?.category||""),
    due,urgent:urgent(due),pending:["received","processing","analyzed"].includes(s.status),conflict:rec.method==="ambigu"||!!(rec.societe&&rec.societe!==company),
    url:r?.fileUrl||"/api/scan-email/"+s.id,review:split?"/admin/scans/lot?scan="+s.id:r?reviewHref(r.kind,r.id):"/admin/scans?classique=1",
    error:s.status==="error"?"Scan illisible ou en erreur":r?.category==="pub"?"Publicité exclue":r?.category==="inconnu"?"Nature à identifier":r?.category==="client_envoi"?"Dépôt client":undefined,scanner:s.fromAddress||""})
 }
 return {today:parisDay(new Date()),rows:markDuplicates(checkHistory(rows)),clients:[...active].sort(),profiles,canConfigure:role==="admin"||role==="owner",contacts:companies.filter(c=>transmissionAddress(c.emailTransmission)).map(c=>c.nom),ai:aiConfigured(),events:history.slice(0,100).map(e=>e.createdAt.toLocaleString("fr-FR",{timeZone:"Europe/Paris"})+" · "+(e.meta?.label||e.action)+" · "+e.acteur)}
}
