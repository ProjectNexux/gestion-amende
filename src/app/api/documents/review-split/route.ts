import {isAdminSession,getUserId} from "@/lib/auth"
import {getVisibleSocieteFilter} from "@/lib/org-scope"
import {prisma} from "@/lib/prisma"
import {splitOriginal} from "@/lib/split-original"
import {fileHash} from "@/lib/document-import"
import {processPendingEmailScans} from "@/lib/email-process"
import {after} from "next/server"
import {PDFDocument} from "pdf-lib"
import {validatedPlan} from "@/lib/page-plan"
export const maxDuration=300
async function find(id:string){
 if(!id||!await isAdminSession())return null
 return prisma.emailScan.findFirst({where:{id,status:"review_split",...await getVisibleSocieteFilter()},select:{id:true,societe:true,updatedAt:true,fileName:true,fileHash:true,fileMime:true,parsedData:true,fromAddress:true}})
}
export async function GET(req:Request){
 const scan=await find(new URL(req.url).searchParams.get("id")||"")
 if(!scan)return new Response(null,{status:404})
 const {mode,size,mailPreview}=JSON.parse(scan.parsedData||"{}")
 let insights
 if(mailPreview){
   try{
    const {readPreview}=await import("@/lib/centre/analyse")
    readPreview(await (await import("@/lib/org-scope")).requireOrganizationId(),scan.fileHash,mailPreview)
    insights=mailPreview
   }catch{ /* A changed key requires a new preview. */ }
 }
 return Response.json({name:scan.fileName,version:scan.updatedAt.toISOString(),mode,size,insights},{headers:{"Cache-Control":"no-store"}})
}
export async function POST(req:Request){
 const user=await getUserId()
 const body=await req.json().catch(()=>null)
 const scan=await find(body?.id)
 if(!user||!scan||body.confirmed!==true||scan.updatedAt.toISOString()!==body.version)return Response.json({error:"Scan indisponible ou déjà validé."},{status:409})
 try{
 const [raw]=await prisma.$queryRaw<{fileData:Buffer}[]>`SELECT "fileData" FROM "EmailScan" WHERE id=${scan.id} AND "societe"=${scan.societe}`
 const plan=validatedPlan(body.plan,(await PDFDocument.load(raw.fileData)).getPageCount())
 const {readPreview,partAdvice}=await import("@/lib/centre/analyse")
 const preview=body.insights?.length?readPreview(await (await import("@/lib/org-scope")).requireOrganizationId(),fileHash(raw.fileData),body.insights):[]
 if(preview.length&&preview.length!==plan.count)throw Error()
 const split=plan.starts.length>1||plan.turns.some(Boolean)||plan.order?.some((v,i)=>v!==i)
 const parts=split?await splitOriginal(raw.fileData,plan):[]
 const lot=crypto.randomUUID()
 const ids=await prisma.$transaction(async tx=>{
 const result=await tx.emailScan.updateMany({where:{id:scan.id,societe:scan.societe,status:"review_split",updatedAt:scan.updatedAt},data:{status:split?"bundle_original":"received",parsedData:JSON.stringify(split?plan:{...plan,splitReviewed:true,preview}),manualClassifiedAt:new Date(),manualClassifiedByUserId:user}})
 if(result.count!==1)throw Error()
 if(!split)return [scan.id]
 const ids:string[]=[]
 for(const p of parts){
  const row=await tx.emailScan.create({data:{messageId:"lot-"+lot+"-"+p.from+"-"+p.to,societe:scan.societe,status:"received",fileData:p.data,fileName:scan.fileName.slice(0,130)+"-p"+p.from+"-"+p.to+".pdf",fileHash:fileHash(p.data),fileSize:p.data.length,fileMime:"application/pdf",fromAddress:scan.fromAddress,parsedData:partAdvice(preview,p.from,p.to,plan.order)??JSON.stringify({splitReviewed:true}),subject:"Original "+scan.id+" · pages "+p.from+" à "+p.to},select:{id:true}})
  ids.push(row.id)
 }
 return ids
 },{timeout:60000})
 after(async()=>{for(const id of ids)await processPendingEmailScans(id)})
 return Response.json({id:ids[0],lot:split?lot:""})
 }catch{return Response.json({error:"Validation impossible. Vérifiez le plan, les annotations et les doublons. L’original est conservé."},{status:409})}
}
