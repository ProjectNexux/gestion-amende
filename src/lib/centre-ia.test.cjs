require("tsx/cjs")
const {test}=require("node:test")
const assert=require("node:assert/strict")
const {grade,markDuplicates,selection}=require("./centre/rules.ts")
const {compareAdvice}=require("./centre/advice.ts")
const a={nom:"Azur Test",siret:"11111111111111"}
const b={nom:"Lumen Test",siret:"22222222222222"}
const rec={societe:a.nom,method:"siret"}
const row={id:"1",company:a.nom,method:"siret",active:true,kind:"courrier",category:"document",complete:true,ref:"",visible:false,amount:null}
test("courrier lisible sans référence, justificatif et facture",()=>{
 assert.equal(grade(row).stage,"pret")
 assert.equal(grade({...row,category:"certificat_immatriculation"}).stage,"pret")
 for(const category of ["facture","mise_en_demeure","impot","contravention"])assert.equal(grade({...row,category,verified:true}).stage,"verifier")
 assert.equal(grade({...row,complete:false,verified:true}).stage,"bloque")
 assert.equal(grade({...row,reviewReason:"Lisibilité à confirmer"}).stage,"verifier")
 assert.equal(grade({...row,reviewReason:"Lisibilité à confirmer",verified:true}).stage,"pret")
})
test("la suggestion ne crée jamais une identité vérifiée",()=>{
 const valid=compareAdvice([{company:a.nom}],rec,[a,b],{})
 assert.equal(valid.agrees,true)
 assert.equal(grade({...row,ai:valid.advice,aiAgrees:valid.agrees}).stage,"pret")
 assert.equal(grade({...row,ai:valid.advice,aiAgrees:true,method:"nom-fichier"}).stage,"verifier")
 const proposal=compareAdvice([{company:a.nom,ref:"A5",amount:"15,40"}],rec,[a,b],{})
 assert.equal(proposal.agrees,false)
 assert.equal(proposal.suggestion.amount,15.4)
 assert.equal(proposal.suggestion.ref,"A5")
 assert.equal(compareAdvice([{company:b.nom}],rec,[a,b],{}).method,"ambigu")
 assert.equal(compareAdvice([{company:a.nom},{company:b.nom}],rec,[a,b],{}).agrees,false)
 assert.equal(compareAdvice([{company:a.nom,warning:"Doute"}],rec,[a,b],{}).agrees,false)
})
test("accès suspendus et doublons exclus du lot",()=>{
 for(const r of [{...row,visible:true},{...row,visible:true,sent:"ancien",accessMissing:true},{...row,duplicate:true}]){
  assert.equal(grade(r).stage,"bloque");assert.throws(()=>selection([r],[r]))
 }
 assert.ok(markDuplicates([row,{...row,id:"2"}]).every(r=>!r.duplicate))
 assert.ok(markDuplicates([{...row,ref:"AB-21"},{...row,id:"2",ref:"AB21"}]).every(r=>r.duplicate))
})

test("une seule clé serveur, arrêt explicite et absence de clé",()=>{
 const {aiConfigured}=require("./centre/analyse.ts")
 const keys=["COREADMIN_AI","OPTIMOVE_AI","CoreAdmin","OPENAI_API_KEY"]
 const backup=keys.map(k=>process.env[k])
 try{
  keys.forEach(k=>delete process.env[k])
  assert.equal(aiConfigured(),false)
  process.env.CoreAdmin="   ";process.env.OPENAI_API_KEY="    ";assert.equal(aiConfigured(),false)
  process.env.OPENAI_API_KEY="fictif";assert.equal(aiConfigured(),true)
  process.env.OPTIMOVE_AI="disabled";assert.equal(aiConfigured(),false)
  process.env.COREADMIN_AI="enabled";assert.equal(aiConfigured(),true)
  process.env.COREADMIN_AI="disabled";assert.equal(aiConfigured(),false)
 }finally{keys.forEach((k,i)=>{if(backup[i]==null)delete process.env[k];else process.env[k]=backup[i]})}
})
test("secret Vercel CoreAdmin seul : image, texte OCR, signature et arrêt",async()=>{
 const {analyse,readPreview}=require("./centre/analyse.ts")
 const {scannerAdvice}=require("./centre/advice.ts")
 const keys=["COREADMIN_AI","OPTIMOVE_AI","CoreAdmin","OPENAI_API_KEY"]
 const backup=keys.map(k=>process.env[k])
 const savedFetch=global.fetch
 const file="1".repeat(64),org="organisation-fictive"
 const image="data:image/jpeg;base64,/9j/2Q=="
 const calls=[]
 try{
  keys.forEach(k=>delete process.env[k])
  process.env.CoreAdmin="  fictif-vercel  "
  global.fetch=async(url,params)=>{
   const body=JSON.parse(params.body)
   calls.push({url,auth:params.headers.Authorization,store:body.store,content:body.input[0].content})
   const page={page:1,start:true,type:"Facture",company:"Atlas Exemple",issuer:null,siret:null,ref:"F001",plate:null,amount:"15.30",discount:null,due:null,action:null,warning:null}
   return Response.json({status:"completed",output:[{type:"message",content:[{type:"output_text",text:JSON.stringify({pages:[page]})}]}]})
  }
  const run=()=>analyse(org,{json:async()=>({confirmed:true,file,pages:[{page:1,text:"",image}]})})
  const response=await run()
  assert.equal(response.status,200)
  const payload=await response.json()
  assert.ok(!JSON.stringify(payload).includes("fictif-vercel"))
  assert.equal(readPreview(org,file,payload.pages)[0].ref,"F001")
  assert.throws(()=>readPreview("autre",file,payload.pages))
  assert.equal((await scannerAdvice(org,"Exemple OCR F001"))[0].amount,"15.30")
  assert.equal(calls.length,2)
  for(const call of calls){
   assert.equal(call.url,"https://api.openai.com/v1/responses")
   assert.equal(call.auth,"Bearer fictif-vercel")
   assert.equal(call.store,false)
  }
  assert.equal(calls[0].content[1].image_url,image)
  assert.equal(JSON.parse(calls[1].content[0].text).text,"Exemple OCR F001")
  process.env.COREADMIN_AI="disabled"
  assert.equal((await run()).status,503)
  assert.throws(()=>readPreview(org,file,payload.pages))
  assert.equal(calls.length,2)
 }finally{
  global.fetch=savedFetch
  keys.forEach((k,i)=>{if(backup[i]==null)delete process.env[k];else process.env[k]=backup[i]})
 }
})
test("correction guidée, urgences en tête et suggestions sans écrasement",()=>{
 const {reviewDraft,exceptions}=require("./centre/rules.ts")
 const item={...row,category:"facture",ai:"proposition",suggestion:{ref:"ABCDE",amount:220,due:"10/11/2040"},amount:12}
 const draft=reviewDraft(item)
 assert.equal(draft.amount,12);assert.equal(draft.ref,"ABCDE");assert.equal(item.ref,"")
 assert.equal(draft.due,"10/11/2040")
 assert.equal(grade(draft).stage,"verifier")
 for(const fields of [{conflict:true},{duplicate:true},{pending:true},{sent:"date"},{visible:true},{verified:true},{historyConflict:true},{suggestion:{company:b.nom,ref:"F2"}}]){
   assert.equal(reviewDraft({...item,...fields}).ref,"")
 }
 assert.deepEqual(exceptions([item,{...item,id:"urgent",urgent:true},{...item,pending:true},{...item,visible:true},row]).map(r=>r.id),["urgent","1"])
})
test("pas de destinataire suggéré en cas de contradiction, même si le modèle choisit une société",()=>{
 const page={company:b.nom,ref:"AMB-078",amount:"217.30"}
 const local={societe:null,method:"ambigu"}
 for(const x of [local,rec]){
  const review=compareAdvice([page],x,[a,b],{})
  assert.equal(review.suggestion.company,undefined)
  assert.ok(!review.advice.includes(b.nom))
  assert.equal(review.method,"ambigu")
  assert.equal(review.agrees,false)
 }
 const warning="Présence de deux lignes destinataire, ambiguïté entre deux sociétés."
 const doubtful=compareAdvice([{...page,warning}],{societe:null,method:"inconnu"},[a,b],{})
 assert.equal(doubtful.suggestion.company,undefined)
 assert.equal(doubtful.suggestion.ref,"AMB-078")
 assert.equal(doubtful.agrees,false)
 const safe=compareAdvice([{...page,warning:"Spécimen fictif"}],{societe:null,method:"inconnu"},[a,b],{})
 assert.equal(safe.suggestion.company,b.nom)
})
test("classement assisté si le lecteur local ne sait pas identifier la facture",()=>{
 const {inferInvoice}=require("./centre/advice.ts")
 const first={type:" Facture ",start:true,ref:"F-001"}
 assert.equal(inferInvoice("inconnu",[first],false),true)
 assert.equal(inferInvoice("inconnu",[first,{start:false,type:null}],false),true)
 assert.equal(inferInvoice("inconnu",[{type:"FACTURE",amount:null,company:null}],false),true)
 for(const type of ["contravention","mise_en_demeure","impot","facture","pub","urssaf","sinistre"])
   assert.equal(inferInvoice(type,[first],false),false)
 assert.equal(inferInvoice("inconnu",[first],true),false)
})
test("une référence à une facture, un devis ou un lot mixte ne suffit pas",()=>{
 const {inferInvoice}=require("./centre/advice.ts")
 const invoice={type:"facture",ref:"F-001",start:true}
 for(const pages of [[],[{type:null}],[{type:"facture pro forma"}],[{type:"avoir sur facture"}],[{type:"devis"}],
   [invoice,{type:"contrat"}],[invoice,{type:"facture",ref:"F-002"}],[invoice,{...invoice,start:true}]]){
   assert.equal(inferInvoice("inconnu",pages,false),false)
 }
})
test("les chiffres suggérés restent provisoires et ne changent pas les valeurs validées",()=>{
 const {invoiceDisplay,getFactureData}=require("./comptabilite.ts")
 const saved={reference:null,montant:26,invoiceReview:{reference:"F-001",montant:58,echeance:"22/02/2027",unassigned:true,conflict:false}}
 assert.equal(invoiceDisplay(saved,true).reference,"F-001")
 assert.equal(invoiceDisplay(saved,true).montant,26)
 assert.equal(invoiceDisplay(saved,false).reference,undefined)
 assert.equal(invoiceDisplay(saved,false).invoiceReview,undefined)
 assert.equal(getFactureData(saved).reference,null)
 const draft={...row,category:"facture",needsAmount:true,aiAgrees:false,ai:"facture",suggestion:{ref:"F-001",amount:58}}
 const readyFields=require("./centre/rules.ts").reviewDraft(draft)
 assert.equal(readyFields.ref,"F-001")
 assert.equal(readyFields.amount,58)
 assert.equal(grade(readyFields).stage,"verifier")
 assert.throws(()=>selection([readyFields],[readyFields]))
})
