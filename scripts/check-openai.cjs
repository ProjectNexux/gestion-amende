// Run from the project root using node --import tsx scripts/check-openai.cjs.
// Fixed synthetic inputs only. No database or uploads. A live call can incur API usage.
const {aiConfigured,analyse,readPreview}=require("../src/lib/centre/analyse.ts")
const {createHash}=require("node:crypto")
const fs=require("node:fs"),path=require("node:path")
const report=path.join(__dirname,"..","..","validation-ia","openai-checks.json")
function record(checks){
 if(fs.existsSync(path.dirname(report)))fs.writeFileSync(report,JSON.stringify({time:new Date().toISOString(),checks},null,2))
}
async function check(){
 if(!aiConfigured())throw Error("Clé serveur absente ou IA désactivée. Aucun appel effectué.")
 const pages=[
  {page:1,text:"SPÉCIMEN FICTIF. Facture n° TEST-8241. Destinataire : Atlas Fictif. Total TTC 125,00 EUR. Page 1 sur 2."},
  {page:2,text:"SPÉCIMEN FICTIF. Suite de la facture n° TEST-8241. Destinataire : Atlas Fictif. Page 2 sur 2."},
  {page:3,text:"SPÉCIMEN FICTIF. Nouveau document. Facture n° TEST-9235. Destinataire : Orion Fictif. Total TTC 62,00 EUR. Page 1 sur 1."}
 ]
 const file=createHash("sha256").update(JSON.stringify(pages)).digest("hex")
 const response=await analyse("test-isole",{json:async()=>({pages,file,confirmed:true})})
 const result=await response.json()
 if(!response.ok)throw Error(result.error||"Échec du service")
 const docs=readPreview("test-isole",file,result.pages)
 const checks={}
 for(const [index,name,ref,amount] of [[0,"Atlas Fictif","TEST-8241",125],[1,"Atlas Fictif","TEST-8241",null],[2,"Orion Fictif","TEST-9235",62]]){
  const p=docs[index],prefix="page"+(index+1)+"_"
  checks[prefix+"start"]=p.start===(index!==1)
  checks[prefix+"company"]=p.company?.trim().toLowerCase()===name.toLowerCase()
  checks[prefix+"reference"]=p.ref===ref
  if(amount!==null)checks[prefix+"amount"]=Number(p.amount?.replace(",","."))===amount
 }
 record(checks)
 const failed=Object.keys(checks).filter(key=>!checks[key])
 if(failed.length)throw Error("Résultat inattendu · "+failed.join(", "))
 console.log("PASS OpenAI · trois pages fictives, deux documents, destinataires, références et montants vérifiés.")
}
check().catch(error=>{console.error(error.message);process.exitCode=1})
