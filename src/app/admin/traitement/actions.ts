"use server"
import {isAdminSession,getUserId} from "@/lib/auth"
import {requireOrganizationId,getVisibleSocieteFilter} from "@/lib/org-scope"
import {loadCentre} from "@/lib/centre/load"
import {selection,markDuplicates,grade,profilesValid,type Command,type Reply} from "@/lib/centre/rules"
import {prisma} from "@/lib/prisma"
import {dispatch,enqueue} from "@/lib/centre/outbox"
import type {Notice} from "@/lib/centre/daily"
import {publishReviewed} from "@/app/courriers/a-transmettre/publish"
import {revalidatePath} from "next/cache"
import type {Prisma} from "@prisma/client"

export async function operate(cmd:Command):Promise<Reply>{
 const actor=await getUserId()
 if(!actor||!await isAdminSession())return {error:"Accès refusé."}
 const org=await requireOrganizationId(),scope=await getVisibleSocieteFilter()
 const panel=await loadCentre()
 const log=(action:string,data:object)=>({organizationId:org,action,acteur:actor,details:JSON.stringify(data)})
 let message=""
 if(cmd.action==="load")return {panel}
 if(cmd.action==="assist"){
  const requested=cmd.items?.[0]
  const row=panel.rows.find(r=>r.id===requested?.id)
  if(!panel.ai||cmd.confirmed!==true||cmd.items?.length!==1||!row||row.source!==requested?.source||
     row.version!==requested.version||row.pending||row.kind==="scan"||grade(row).stage!=="verifier"){
    return {error:"Analyse indisponible pour ce document. Actualisez la liste."}
  }
  const sourceFilter={...scope,id:row.source,status:"created",
   ...(row.kind==="pv"?{contraventionId:row.id}:{courrierId:row.id})}
  const source=await prisma.emailScan.findFirst({where:sourceFilter,select:{ocrText:true}})
  if(!source)return {error:"Source introuvable. Actualisez le dossier."}
  try{
   const {scannerAdvice,compareAdvice}=await import("@/lib/centre/advice")
   let hints:import("@/lib/centre/analyse").Insight[]
   if(source.ocrText && source.ocrText.replace(/\s/g,"").length>=80) {
    hints=await scannerAdvice(org,source.ocrText)
   } else {
    const original=await prisma.emailScan.findFirst({where:sourceFilter,select:{fileData:true,fileMime:true}})
    if(!original?.fileData?.length)return {error:"Fichier original indisponible."}
    const {mailAdvice}=await import("@/lib/centre/mail-advice")
    hints=await mailAdvice(org,Buffer.from(original.fileData),original.fileMime)
   }
   const clients=await prisma.societe.findMany({where:{organizationId:org,nom:{in:panel.clients},disabledAt:null,archivedAt:null,isOrganizationHome:false},select:{nom:true,siret:true,tradeName:true}})
   const review=compareAdvice(hints,{societe:row.active?row.company:null,method:"inconnu"},clients,{reference:row.ref,montant:row.amount,echeance:row.due})
   return {draft:{...row,ai:review.advice,aiAgrees:review.agrees,suggestion:review.suggestion,
      conflict:row.conflict||review.method==="ambigu"}}
  }catch{return {error:"OpenAI indisponible. Vous pouvez vérifier les champs manuellement."}}
 }
 if(cmd.action==="profiles"){
  if(!panel.canConfigure||!cmd.profiles||!profilesValid(cmd.profiles))return {error:"Configuration refusée. Vérifiez les noms, adresses et tailles."}
  await prisma.organizationAudit.create({data:log("scanner_profiles",cmd.profiles)})
  message="Réglages enregistrés."
 }else if(cmd.action==="correct"&&cmd.confirmed===true){
  const edit=cmd.items?.[0]
  const before=panel.rows.find(r=>r.id===edit?.id)
  if(!edit||!before||edit.version!==before.version||before.pending||before.sent||before.visible||before.duplicate||before.error||before.kind==="scan"||!before.complete||!panel.clients.includes(edit.company)||typeof edit.ref!=="string"||edit.ref.length>100||typeof edit.due!=="string"&&edit.due!==undefined||edit.amount!==null&&(!Number.isFinite(edit.amount)||edit.amount>1e9))return {error:"Correction indisponible. Actualisez le dossier."}
  const next={...before,company:edit.company,active:true,verified:true,ref:edit.ref.trim(),amount:edit.amount,due:edit.due}
  const checked=markDuplicates(panel.rows.map(r=>r.id===next.id?next:r)).find(r=>r.id===next.id)!
  if(grade(checked).stage!=="pret")return {error:grade(checked).reason}
  try{
   await prisma.$transaction(async tx=>{
    const recipient=await tx.societe.findFirst({where:{nom:next.company,organizationId:org,disabledAt:null,archivedAt:null,isOrganizationHome:false},select:{id:true}})
    if(!recipient)throw Error()
    const where={id:before.id,AND:[scope,{societe:before.company}],updatedAt:new Date(before.version),visibleClient:false,societesDestinataires:{isEmpty:true}}
    const moving=before.company!==next.company
    let modified:Date
    if(before.kind==="pv"){
     const original=await tx.contravention.findFirst({where,select:{vehiculeId:true,conducteurId:true,transmissionClient:true}})
     if(!original||original.transmissionClient||moving&&(original.vehiculeId||original.conducteurId))throw Error()
     if(await tx.contravention.count({where:{societe:next.company,numAvis:next.ref,id:{not:next.id}}}))throw Error()
     modified=(await tx.contravention.update({where,data:{societe:next.company,numAvis:next.ref,montantAmende:next.amount,dateLimitePaiement:next.due||null},select:{updatedAt:true}})).updatedAt
    }else{
     const original=await tx.courrier.findFirst({where,select:{data:true,sinistreId:true,source:true}})
     if(!original||moving&&original.sinistreId||original.source==="CLIENT")throw Error()
     const data=original.data as Prisma.JsonObject
     if(!data||data.transmissionClient)throw Error()
     const corrected = {...data,reference:next.ref,montant:next.amount,echeance:next.due||null} as Prisma.JsonObject
     if (before.category==="facture") {
       corrected.societeConcernee=next.company
       if (corrected.invoiceReview) {
         delete corrected.invoiceReview
         corrected.statutClassification="Nouveau"
       }
     }
     modified=(await tx.courrier.update({where,data:{societe:next.company,data:corrected as Prisma.InputJsonValue},select:{updatedAt:true}})).updatedAt
    }
    await tx.organizationAudit.create({data:log("centre_review",{label:"Contrôle manuel · "+next.lot,id:next.id,version:modified.toISOString()})})
   },{isolationLevel:"Serializable"})
  }catch{return {error:"Correction refusée. Vérifiez les liens avec un véhicule, un sinistre ou un dossier existant."}}
  message="Contrôle enregistré. Le document reste masqué avant transmission."
 }else if(cmd.action==="send"&&cmd.confirmed===true){
  let items:NonNullable<Command["items"]>
  try{items=selection(panel.rows,cmd.items??[])}catch{return {error:"Sélection modifiée, bloquée ou déjà traitée. Actualisez la liste."}}
  let queue:Notice[]=[],missing:string[]=[]
  const result=await publishReviewed(items,true,org,cmd.notify===true?async(tx,actor)=>{const plan=await enqueue(tx,org,actor,items);queue=plan.pending;missing=plan.missing}:undefined)
  if(result.error)return {error:result.error}
  message=items.length+" document(s) transmis au portail."
  if(cmd.notify===true){
   const alerts=queue.filter(n=>n.immediate)
   const regular=queue.filter(n=>!n.immediate).reduce((a,n)=>a+n.docs.length,0)
   if(regular)message+=" "+regular+" document(s) au prochain récapitulatif de 18 h."
   if(missing.length)message+=" Portail uniquement pour "+missing.join(", ")+". Vérifiez les adresses de transmission."
   if(alerts.length)try{
    const outcome=await dispatch(alerts)
    message+=" Alertes envoyées · "+outcome.sent+"."
    if(outcome.failed)message+=" Vérifiez les échecs dans le journal."
   }catch{message+=" Vérifiez le statut des alertes dans le journal."}
  }
 }else return {error:"Validation requise."}
 revalidatePath("/","layout")
 return {message,panel:await loadCentre()}
}
