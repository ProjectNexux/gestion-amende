import {PDFDocument,PDFName,degrees} from "pdf-lib"
import {validatedPlan} from "./page-plan"
export async function splitOriginal(bytes:Buffer,raw:unknown){
 const input=await PDFDocument.load(bytes,{updateMetadata:false})
 const plan=validatedPlan(raw,input.getPageCount())
 if(input.catalog.has(PDFName.of("AcroForm"))||input.getPages().some(p=>p.node.Annots()?.size()))throw Error("PDF annoté ou formulaire")
 const parts=[]
 let total=0
 for(const [i,start] of plan.starts.entries()){
  const end=plan.starts[i+1]??plan.count
  const out=await PDFDocument.create({updateMetadata:false})
  const pages=await out.copyPages(input,Array.from({length:end-start},(_,i)=>plan.order?.[start+i]??start+i))
  pages.forEach((p,j)=>{p.setRotation(degrees((p.getRotation().angle+plan.turns[start+j])%360));out.addPage(p)})
  const data=Buffer.from(await out.save())
  total+=data.length
  if(total>64*1024*1024||data.length>25*1024*1024)throw Error("Lot trop volumineux")
  parts.push({data,from:start+1,to:end})
 }
 return parts
}
