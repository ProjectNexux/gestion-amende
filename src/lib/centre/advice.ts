import {analyse,type Insight} from "./analyse"
import {recipientWarning,validDate} from "./rules"
import type {SocieteCandidate,SocieteRecognition} from "../societe-detector"

export async function scannerAdvice(org:string,text:string){
 const pages=text.split(/^--- PAGE \d+ ---\s*$/m).filter(t=>t.trim()).flatMap(t=>t.match(/[\s\S]{1,24000}/g)??[])
 if(!pages.length||pages.length>500)throw Error("Vérification manuelle requise")
 const hints:Insight[]=[]
 const start=Date.now()
 for(let i=0;i<pages.length;i+=8){
  if(Date.now()-start>90000)throw Error("Délai dépassé")
  const response=await analyse(org,{json:async()=>({confirmed:true,pages:pages.slice(i,i+8).map((text,j)=>({page:i+j+1,text}))})})
  if(!response.ok)throw Error("Analyse incomplète")
  hints.push(...(await response.json()).pages)
 }
 return hints
}
const norm=(value:unknown)=>String(value??"").normalize("NFD").toLowerCase().replace(/[^a-z0-9]/g,"")
const euros=(v:string)=>/^\d+(?:[,.]\d{1,2})?$/.test(v.replace(/[\s€]/g,""))?Number(v.replace(/[\s€]/g,"").replace(",",".")):NaN

// Only the category can be inferred. Never merge separate documents or replace a local decision.
export function inferInvoice(localType: string, pages: Insight[], manuallyClassified: boolean): boolean {
 if (manuallyClassified || localType !== "inconnu" || !pages.length) return false
 if (pages.some((p,i) => i > 0 && p.start)) return false
 const types = pages.map(p => p.type?.trim().toLowerCase()).filter(Boolean)
 if (!types.length || !types.every(t => t === "facture" || t === "invoice")) return false
 const references = new Set(pages.map(p => p.ref?.trim().toUpperCase()).filter(Boolean))
 return references.size <= 1
}

// The model can suggest a value or raise a warning, never assign a recipient or authorize publication.
export function compareAdvice(pages:Insight[],local:SocieteRecognition,companies:SocieteCandidate[],fields:Record<string,unknown>,plate?:string){
 const target=companies.find(c=>c.nom===local.societe)
 const nameMatches=(name:string,c:SocieteCandidate)=>[c.nom,c.tradeName].some(v=>!!v&&norm(v)===norm(name))
 const names=pages.flatMap(p=>p.company?[p.company]:[])
 const ids=pages.flatMap(p=>p.siret?[p.siret]:[])
 const matching=companies.filter(c=>names.every(n=>nameMatches(n,c))&&ids.every(id=>!!c.siret&&norm(id)===norm(c.siret)))
 const identity=names.length+ids.length>0
 const conflict=local.method==="ambigu"||!!target&&(names.some(n=>!nameMatches(n,target))||ids.some(id=>!!target.siret&&norm(id)!==norm(target.siret))||pages.some(p=>p.plate&&plate&&norm(plate)!==norm(p.plate)))
 const withholdCompany=conflict||pages.some(p=>recipientWarning(p.warning))
 const ref=fields.numAvis||fields.reference||fields.referenceAssureur
 const amount=fields.montantAmende??fields.montant??fields.montantDu
 const due=fields.dateLimitePaiement||fields.echeance||fields.dateEcheance
 const unique=(k:"ref"|"amount"|"due")=>[...new Set(pages.flatMap(p=>p[k]?.trim()?[p[k]!.trim()]:[]))]
 const refs=unique("ref"),amounts=unique("amount"),dates=unique("due")
 const suggestion={
  ...(!withholdCompany&&identity&&matching.length===1?{company:matching[0].nom}:{}),
  ...(refs.length===1&&refs[0].length<=100?{ref:refs[0]}:{}),
  ...(amounts.length===1&&euros(amounts[0])>0&&euros(amounts[0])<=1e9?{amount:euros(amounts[0])}:{}),
  ...(dates.length===1&&validDate(dates[0])?{due:dates[0]}:{})
 }
 const agrees=!!target&&identity&&matching.length===1&&matching[0]===target&&!conflict&&
  !pages.some((p,i)=>p.warning||(i>0&&p.start))&&
  refs.every(v=>!!ref&&norm(v)===norm(ref))&&amounts.every(v=>euros(v)===amount)&&dates.every(v=>v===due)&&
  (!ref||!!refs.length)&&(amount==null||!!amounts.length)&&(!due||!!dates.length)
 const advice=[...new Set(pages.flatMap(p=>[p.warning,p.type,...(withholdCompany?[]:[p.company,p.siret]),p.issuer,p.ref,p.plate,p.amount&&p.amount+" €",p.discount&&"Minoré "+p.discount+" €",p.due,p.action]).filter(Boolean))].join(" · ").slice(0,1200)
 return {advice:advice||"Aucune information exploitable",suggestion,agrees,...(conflict?{societe:null,method:"ambigu" as const}:{})}
}
