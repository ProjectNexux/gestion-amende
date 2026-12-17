// Internal transaction. Only operate() exposes the validated selection.
import {isAdminSession,getUserId} from "@/lib/auth"
import {getVisibleSocieteFilter} from "@/lib/org-scope"
import {prisma} from "@/lib/prisma"
import {deliveryStatus} from "@/lib/fine-delivery-status"
import {checkSelection,eligibleCompany} from "@/lib/review-selection"
import {revalidatePath} from "next/cache"
import type {Prisma} from "@prisma/client"

export async function publishReviewed(raw:unknown,confirmed:boolean,org?:string,queue?:(tx:Prisma.TransactionClient,actor:string)=>Promise<void>){
 const actor=await getUserId()
 if(!actor||!await isAdminSession()||confirmed!==true||!checkSelection(raw))return {error:"Sélection non autorisée ou incomplète."}
 const scope=await getVisibleSocieteFilter()
 try{
  await prisma.$transaction(async tx=>{
   const active=new Set((await tx.societe.findMany({
    where:{AND:[{nom:scope.societe},{nom:{in:raw.map(r=>r.company)}}],isOrganizationHome:false,disabledAt:null,archivedAt:null},
    select:{nom:true}
   })).map(s=>s.nom))
   const stamp=new Date().toISOString()
   for(const r of raw){
    const select={societe:true,updatedAt:true,visibleClient:true,societesDestinataires:true}
    const where={id:r.id,...scope}
    const item=r.kind==="pv"?
     await tx.contravention.findFirst({where,select:{...select,transmissionClient:true,numAvis:true}}):
     await tx.courrier.findFirst({where,select:{...select,data:true,type:true,fileSize:true}})
    if(!item||!eligibleCompany(r,active,item,deliveryStatus(item).sent))throw Error()
    const source=await tx.emailScan.findFirst({where:{...scope,status:"created",...(r.kind==="pv"?{contraventionId:r.id}:{courrierId:r.id})},select:{id:true}})
    if(!source)throw Error()
    const condition={id:r.id,societe:r.company,updatedAt:item.updatedAt,visibleClient:false,societesDestinataires:{isEmpty:true}}
    const access={visibleClient:true,societesDestinataires:[r.company]}
    const info={societe:r.company,societes:[r.company],transmisAt:stamp,transmisPar:actor,statutConsultation:"Non consulté",notifications:[],
     historique:[{date:stamp,action:"Validation collective par "+actor},{date:stamp,action:"Transmis à "+r.company}]}
    if("numAvis" in item){
     if(!item.numAvis?.trim()||item.transmissionClient!=null||await tx.contravention.count({where:{societe:r.company,numAvis:item.numAvis}})!==1)throw Error()
     const result=await tx.contravention.updateMany({where:condition,data:{...access,transmissionClient:info}})
     if(result.count!==1)throw Error()
    }else{
     const data=item.data
     if(!data||typeof data!=="object"||Array.isArray(data)||data.transmissionClient||!item.fileSize||["pub","client_envoi","inconnu"].includes(item.type))throw Error()
     const result=await tx.courrier.updateMany({where:condition,data:{...access,data:{...data,transmissionClient:info,documentReview:{completedAt:stamp}} as Prisma.InputJsonValue}})
     if(result.count!==1)throw Error()
    }
   }
   if(org&&queue)await queue(tx,actor)
   if(org)await tx.organizationAudit.create({data:{organizationId:org,action:"centre_delivery",acteur:actor,details:JSON.stringify({label:"Transmission de "+raw.length+" document(s)",ids:raw.map(r=>r.id)})}})
  },{isolationLevel:"Serializable",timeout:30000})
 }catch{return {error:"Transmission non confirmée. Actualisez la liste et vérifiez les destinataires, les références et les doublons avant de réessayer."}}
 revalidatePath("/","layout")
 return {count:raw.length}
}

