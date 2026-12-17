import {isIsolatedClient,operationalScope} from "@/lib/operational-scope"
import {createHash,randomUUID} from "node:crypto"
import type {Prisma} from "@prisma/client"
import {prisma} from "@/lib/prisma"
import {sendDocumentTransmissionEmail} from "@/lib/user-invitation-email"
import {clock,dueGroups,prepareNotices,summary,transmissionAddress,type Notice,type NoticeDoc} from "./daily"
import {grouped} from "./rules"

const hash=(key:string)=>"dispatch_"+createHash("sha256").update(key).digest("hex")
type Row=NoticeDoc & {company:string}
export type NotificationPlan={pending:Notice[];missing:string[]}
const docKey=(doc:NoticeDoc)=>doc.kind+"/"+doc.id
const alertKey=(org:string,client:string,day:string,doc:NoticeDoc)=>hash(JSON.stringify([org,client,"alert",day,docKey(doc)]))
export async function enqueue(tx:Prisma.TransactionClient,org:string,actor:string,rows:Row[]):Promise<NotificationPlan>{
 const missing:string[]=[]
 const clients=await tx.societe.findMany({where:{organizationId:org,nom:{in:rows.map(r=>r.company)},disabledAt:null,archivedAt:null,isOrganizationHome:false},select:{id:true,nom:true,emailTransmission:true}})
 const pending:Notice[]=[]
 const now=new Date()
 const {day}=clock(now)
 for(const [company,items] of grouped(rows)){
  const docs=[...new Map(items.map(d=>[docKey(d),d])).values()]
  const client=clients.find(c=>c.nom===company)
  if(client && isIsolatedClient(client.id))continue
  if(!client||!transmissionAddress(client.emailTransmission)){
   missing.push(company)
   await tx.organizationAudit.create({data:{organizationId:org,action:"centre_email",acteur:actor,details:JSON.stringify({ids:docs.map(d=>d.id),label:"Portail uniquement · adresse absente ou invalide · "+company})}})
   continue
  }
  // Double-clicks and resubmissions must not turn one urgency into several alerts.
  const key=(d:NoticeDoc)=>alertKey(org,client.id,day,d)
  const alerts=docs.filter(d=>d.urgent)
  const reserved=alerts.length?await tx.organizationAudit.createManyAndReturn({
   data:alerts.map(d=>({id:key(d),organizationId:org,action:"centre_alert",acteur:actor})),
   select:{id:true},skipDuplicates:true
  }):[]
  const selected=new Set(reserved.map(r=>r.id))
  pending.push(...prepareNotices(org,client.id,company,docs.filter(d=>!d.urgent||selected.has(key(d))),now,randomUUID))
 }
 if(pending.length)await tx.organizationAudit.createMany({data:pending.map(n=>({id:n.id,organizationId:org,acteur:actor,action:"centre_pending",details:JSON.stringify({...n,ids:n.docs.map(d=>d.id),label:n.immediate?"Alerte urgente en attente":"Récapitulatif prévu le "+n.day.split("-").reverse().join("/")+" à 18 h"})}))})
 return {pending,missing}
}

// A unique claim is committed before SMTP. An ambiguous SMTP outcome cannot safely be retried automatically.
export async function dispatch(queue:Notice[],now=new Date()){
 let sent=0,failed=0
 const scopes=new Map<string,Awaited<ReturnType<typeof operationalScope>>>()
 for(const [key,group] of dueGroups(queue.filter(n=>!isIsolatedClient(n.client)),now)){
  if(sent+failed>=30)break
  const n=group[0]
  const company=await prisma.societe.findFirst({where:{id:n.client,nom:n.company,organizationId:n.org,isOrganizationHome:false,disabledAt:null,archivedAt:null},select:{emailTransmission:true}})
  const to=transmissionAddress(company?.emailTransmission)
  const docs=[...new Map(group.flatMap(g=>g.docs).map(d=>[docKey(d),d])).values()]
  // A shared original belongs to the first recipient. Check both ownership and explicit access.
  const scope=scopes.get(n.org)??await operationalScope(prisma,n.org)
  scopes.set(n.org,scope)
  const filter=(kind:string)=>({id:{in:docs.filter(d=>d.kind===kind).map(d=>d.id)},...scope,visibleClient:true,societesDestinataires:{has:n.company}})
  const [pv,mail]=await Promise.all([prisma.contravention.findMany({where:filter("pv"),select:{id:true}}),prisma.courrier.findMany({where:filter("courrier"),select:{id:true}})])
  const eligible=new Set([...pv.map(d=>"pv/"+d.id),...mail.map(d=>"courrier/"+d.id)])
  const day=clock(now).day
  const alert=(doc:NoticeDoc)=>alertKey(n.org,n.client,day,doc)
  const alerts=n.immediate?[]:await prisma.organizationAudit.findMany({
   where:{organizationId:n.org,action:"centre_alert",id:{in:docs.map(alert)}},select:{id:true}
  })
  const urgent=new Set(alerts.map(a=>a.id))
  const visible=docs.filter(d=>eligible.has(docKey(d))&&!urgent.has(alert(d)))
  const allowed=!!to&&visible.length>0
  if(allowed){
   // Claim both the calendar slot and each queued event atomically, even across a midnight restart.
   try{
    await prisma.organizationAudit.createMany({data:[
     {id:hash(key),organizationId:n.org,action:"centre_claim",acteur:"Automate",details:JSON.stringify({ids:visible.map(d=>d.id),label:"Envoi engagé · confirmation en attente"})},
     ...group.map(g=>({id:"locked_"+g.id,organizationId:g.org,action:"centre_lock",acteur:"Automate",details:null}))
    ]})
   }catch(error){
    if((error as {code?:string})?.code==="P2002")continue
    throw error
   }
  }
  let ok=false
  if(allowed&&to){
   try{
    await sendDocumentTransmissionEmail({to,societeName:n.company,grouped:true,...summary(visible,n.immediate)})
    ok=true;sent++
   }catch{failed++}
  }else if(!urgent.size||visible.length)failed++
  const label=!visible.length&&urgent.size?"Alerte déjà prise en compte":ok?(n.immediate?"Urgence envoyée":"Récapitulatif quotidien envoyé"):allowed?"Envoi non confirmé · contrôle requis":"Sans envoi · adresse ou accès indisponible"
  const included=new Set(visible.map(docKey))
  const receipts=group.map(g=>({id:"done_"+g.id,organizationId:n.org,action:"centre_email",acteur:"Automate",details:JSON.stringify({ids:g.docs.filter(d=>included.has(docKey(d))).map(d=>d.id),label:label+" · "+n.company})}))
  const hidden=docs.filter(d=>!eligible.has(d.kind+"/"+d.id))
  if(hidden.length)receipts.push({id:"hidden_"+n.id,organizationId:n.org,action:"centre_email",acteur:"Automate",details:JSON.stringify({ids:hidden.map(d=>d.id),label:"Sans envoi · accès retiré"})})
  await prisma.organizationAudit.createMany({data:receipts,skipDuplicates:true})
 }
 return {sent,failed}
}
export async function drain(){
 const rows=await prisma.$queryRaw<{id:string;organizationId:string;details:string}[]>`SELECT q.id,q."organizationId",q.details FROM "OrganizationAudit" q
 WHERE q.action='centre_pending' AND NOT EXISTS (SELECT 1 FROM "OrganizationAudit" r WHERE r.id IN ('done_' || q.id,'locked_' || q.id)) ORDER BY q."createdAt"`
 const pending=rows.map(r=>({...JSON.parse(r.details),org:r.organizationId,id:r.id} as Notice))
 return dispatch(pending)
}
