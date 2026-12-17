const test=require("node:test"),assert=require("node:assert/strict")
const fs=require("node:fs"),ts=require("typescript")
function load(file,deps={}){
 const out={}
 const code=ts.transpileModule(fs.readFileSync("src/"+file+".ts","utf8"),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText
 new Function("exports","require",code)(out,n=>{if(n==="zod"||n==="node:crypto")return require(n);if(!(n in deps))throw Error(n);return deps[n]})
 return out
}
const {grade,selection,profilesValid,markDuplicates,grouped}=load("lib/centre/rules")
const plan=load("lib/page-plan")
const detector=load("lib/societe-detector")
const r={id:"a",kind:"pv",company:"ABC",version:"2026-01-01",method:"siret",active:true,complete:true,ref:"A1",amount:25,needsAmount:true,visible:false}
test("automatic grades and manual exception",()=>{
 assert.equal(grade(r).stage,"pret")
 for(const x of [{company:""},{amount:null},{amount:-1},{ref:""},{due:"31/02/2026"},{active:false},{method:"nom-fichier"}])assert.equal(grade({...r,...x}).stage,"verifier")
 for(const x of [{duplicate:true},{conflict:true},{visible:true},{error:"Erreur"},{complete:false}])assert.equal(grade({...r,...x}).stage,"bloque")
 assert.equal(grade({...r,method:"nom",verified:true}).stage,"pret")
 assert.equal(grade({...r,sent:"y",visible:false}).stage,"transmis")
})
test("one hundred maximum and stale or altered data rejected",()=>{
 const rows=Array.from({length:101},(_,i)=>({...r,id:String(i)}))
 assert.equal(selection(rows,rows.slice(0,100)).length,100)
 for(const x of [rows,[],[r,r],[{...r,company:"XYZ"}],[{...r,version:"2"}],[{...r,amount:10}]])assert.throws(()=>selection([r],x))
 assert.throws(()=>selection([{...r,sent:"y"}],[r]))
})
test("duplicate isolation respects companies and grouped messages",()=>{
 const rows=markDuplicates([r,{...r,id:"b",ref:" a1 "},{...r,id:"c",company:"XYZ"}])
 assert.deepEqual(rows.map(d=>grade(d).stage),["bloque","bloque","pret"])
 assert.deepEqual(grouped(rows).map(([name,g])=>[name,g.length]),[["ABC",2],["XYZ",1]])
})
test("scanner profile checked for duplicate senders",()=>{
 const p={name:"Accueil",mode:"fixe",size:4,email:"scanner@example.invalid"}
 assert.ok(profilesValid([p]))
 for(const v of [[p,{...p,email:p.email.toUpperCase()}],[{...p,size:0}],[{...p,mode:"unknown"}]])assert.ok(!profilesValid(v))
})
test("address, SIREN, SIRET and licence plate conflicts",()=>{
 const c=[{nom:"Entreprise Alpha",siret:"12345678901234"},{nom:"Entreprise Beta",addressLine1:"23 rue du Test",postalCode:"75003"}]
 const who=(t,v=[])=>detector.recognizeScanSociete(t,c,v)
 assert.equal(who("SIREN 123456789").societe,c[0].nom)
 assert.equal(who("Destinataire : Entreprise Beta\n12345678901234").method,"ambigu")
 assert.equal(who("12345678901234",["Entreprise Beta"]).method,"ambigu")
 assert.equal(who("12345678901234\n23 rue du Test 75003").method,"ambigu")
})
test("402 pages conserve the two page remainder",()=>{
 const starts=plan.boundaries(Array(402).fill(""),4)
 assert.equal(starts.length,101);assert.equal(starts.at(-1),400)
 plan.validatedPlan({count:402,starts,turns:Array(402).fill(0)},402)
})
test("page movement conserves rotations and no page can disappear",()=>{
 const p={count:4,starts:[0,2],turns:[90,0,180,270]}
 for(let i=0;i<4;i++)for(let j=0;j<4;j++){
 const m=plan.validatedPlan(plan.movePage(p,i,j),4)
 assert.deepEqual(m.turns,(m.order||[0,1,2,3]).map(k=>p.turns[k]))}
 assert.throws(()=>plan.validatedPlan({...p,order:[0,0,2,3]},4))
 assert.equal(plan.nearlyBlank(new Uint8ClampedArray(800).fill(255)),true)
})
test("AI disabled, consent, outage, invalid page, cache and store false",async()=>{
 const env={OPTIMOVE_AI:"disabled",OPENAI_API_KEY:"fake"}
 let calls=0
 const mod={}
 const code=ts.transpileModule(fs.readFileSync("src/lib/centre/analyse.ts","utf8"),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText
 const page={page:1,start:true,type:null,company:null,issuer:null,siret:null,ref:null,plate:null,amount:null,discount:null,due:null,action:null,warning:null}
 new Function("exports","require","process","fetch",code)(mod,n=>n.startsWith("@/")?{isAdminSession:async()=>true,requireOrganizationId:async()=>"test"}:require(n),{env},async(_,opts)=>{
 calls++;assert.equal(JSON.parse(opts.body).store,false)
 if(calls===1)throw Error()
 return Response.json({output:[{type:"message",content:[{type:"output_text",text:JSON.stringify({pages:[{...page,page:calls===2?9:1}]})}]}]})
 })
 const run=async(confirmed=true)=>(await mod.analyse("test",{json:async()=>({confirmed,pages:[{page:1,text:"test"}]})})).status
 assert.equal(await run(),503);env.OPTIMOVE_AI="enabled";assert.equal(await run(false),400)
 assert.equal(await run(),503);assert.equal(await run(),503);assert.equal(await run(),200);assert.equal(await run(),200);assert.equal(calls,3)
})
test("grouped notifications only after manual publication, scoped, urgent first, no attachments",async()=>{
 const rules=load("lib/centre/rules")
 const now=Date.parse("2026-12-15T12:00:00Z")
 assert.ok(rules.urgent("18/12/2026",now));assert.ok(!rules.urgent("19/12/2026",now))
 const rows=[r,{...r,id:"b",ref:"b",urgent:true},{...r,id:"c",company:"XYZ",ref:"c"}]
 const events=[],mail=[]
 let fail=true,admin=true
 const {operate}=load("app/admin/traitement/actions",{
 "@/lib/auth":{isAdminSession:async()=>admin,getUserId:async()=>"tester"},
 "@/lib/org-scope":{requireOrganizationId:async()=>"org",getVisibleSocieteFilter:async()=>({})},
 "@/lib/centre/load":{loadCentre:async()=>({rows})},"@/lib/centre/rules":rules,
 "@/lib/prisma":{prisma:{societe:{findFirst:async({where})=>{assert.equal(where.organizationId,"org");return {emailTransmission:where.nom+"@example.invalid"}}},organizationAudit:{create:async({data})=>events.push(data)}}},
 "@/lib/centre/outbox":{enqueue:async(tx,org,user,items)=>{events.push(org);return {missing:[],pending:[{immediate:true,docs:items.filter(i=>i.urgent)},{immediate:false,docs:items.filter(i=>!i.urgent)}]}},dispatch:async queue=>{mail.push(...queue);return {sent:queue.length}}},
 "@/app/courriers/a-transmettre/publish":{publishReviewed:async(a,b,c,cb)=>{if(fail)return {error:"blocked"};await cb?.({}, "admin");return {count:3}}},
 "next/cache":{revalidatePath:()=>{}}
 })
 const cmd={action:"send",items:rows,confirmed:true,notify:true}
 assert.ok((await operate(cmd)).error);fail=false
 assert.ok((await operate({...cmd,confirmed:false})).error)
 admin=false;assert.ok((await operate(cmd)).error);admin=true
 assert.equal(mail.length,0)
 assert.ok((await operate(cmd)).panel);assert.equal(mail.length,1)
 assert.deepEqual(events,["org"]);assert.equal(mail[0].docs.length,1);assert.equal(mail[0].docs[0].ref,"b")
})

test("prior recipients trigger review without cross-company disclosure",()=>{
 const rules=load("lib/centre/rules")
 const [entry]=rules.checkHistory([r,{...r,id:"x",sent:"date",company:"XYZ"}])
 assert.equal(grade(entry).stage,"verifier")
 assert.ok(!grade(entry).reason.includes("XYZ"))
 assert.equal(grade({...entry,verified:true}).stage,"pret")
})
const daily=load("lib/centre/daily")
test("18h Paris cutoff across summer, winter and year change",()=>{
 for(const [stamp,day] of [["2026-07-14T15:59:00Z","2026-07-14"],["2026-07-14T16:00:00Z","2026-07-15"],["2026-12-31T17:00:00Z","2027-01-01"],["2026-03-29T16:00:00Z","2026-03-30"]])assert.equal(daily.clock(new Date(stamp)).target,day)
})
function sender(fail=false){
 const records=new Map(),mail=[]
 const lookup=async({where})=>where.id.in.filter(id=>id!=="withdrawn").map(id=>({id}))
 const prisma={societe:{findMany:async()=>[{nom:"A"},{nom:"B"}],findFirst:async({where})=>({emailTransmission:where.nom+"@example.invalid"})},contravention:{findMany:lookup},courrier:{findMany:lookup},organizationAudit:{findMany:async()=>[],createMany:async({data,skipDuplicates})=>{
 if(!skipDuplicates&&data.some(d=>records.has(d.id)))throw {code:"P2002"}
 data.forEach(d=>records.set(d.id,d));return {count:data.length}
 }}}
 const mod=load("lib/centre/outbox",{"@/lib/operational-scope":load("lib/operational-scope"),"@/lib/prisma":{prisma},"./daily":daily,"./rules":load("lib/centre/rules"),"@/lib/user-invitation-email":{sendDocumentTransmissionEmail:async m=>{mail.push(m);if(fail)throw Error()}}})
 return {mail,records,...mod}
}
const moment=h=>new Date("2026-12-15T"+h+":00:00Z")
const note=(id,urgent=false,company="A",hour="09")=>daily.prepareNotices("org",company,company,[{...r,id,label:"Facture",ref:id,urgent}],moment(hour),()=>id)
test("two validations, two companies, one urgent, no duplicate despite concurrent executions",async()=>{
 const {dispatch,mail}=sender()
 const queue=[...note("r1"),...note("r2",false,"A","14"),...note("r3",true),...note("r4",false,"B"),...note("withdrawn")]
 await dispatch(queue,moment("15"))
 assert.equal(mail.length,1);assert.match(mail[0].titre,/Urgent/);assert.match(mail[0].message,/r3/)
 await Promise.all([dispatch(queue,moment("17")),dispatch(queue,moment("17"))])
 assert.equal(mail.length,3);assert.equal(mail[1].to,"A@example.invalid");assert.match(mail[1].message,/r1[\s\S]*r2/)
 assert.doesNotMatch(mail[1].message,/r3|r4|withdrawn/);assert.equal(mail[1].attachment,undefined)
 assert.equal(mail[2].to,"B@example.invalid")
 await dispatch(queue,new Date("2026-12-16T17:00:00Z"))
 assert.equal(mail.length,3)
})
test("late arrivals wait for next closure, urgent alert bypasses cutoff",async()=>{
 const {dispatch,mail}=sender()
 const queue=[...note("next",false,"A","19"),...note("urgent",true,"A","19")]
 await dispatch(queue,moment("20"));assert.equal(mail.length,1);assert.match(mail[0].message,/urgent/)
 await dispatch(queue,new Date("2026-12-16T17:00:00Z"));assert.equal(mail.length,2);assert.match(mail[1].message,/next/)
})
test("SMTP uncertainty remains logged without automatic duplicate",async()=>{
 const {dispatch,mail,records}=sender(true)
 const queue=note("retry")
 assert.equal((await dispatch(queue,moment("18"))).failed,1)
 await dispatch(queue,moment("19"));assert.equal(mail.length,1);assert.match(records.get("done_retry").details,/non confirmé/)
})

test("repeated confirmations include a document only once, keeping the latest reference",async()=>{
 const {dispatch,mail}=sender()
 const first=note("same")[0],last=note("same")[0]
 last.id="repeated";last.docs[0].ref="latest"
 await dispatch([first,last],moment("17"))
 assert.equal(mail.length,1);assert.match(mail[0].titre,/1 document disponible/)
 assert.match(mail[0].message,/latest/);assert.doesNotMatch(mail[0].message,/same/)
})
test("a company address cannot be a list of personal recipients",()=>{
 for(const bad of [null,""," ","a@x.invalid,b@y.invalid","a@x.invalid;b@y.invalid","a@x.invalid\nb@y.invalid"])assert.equal(daily.transmissionAddress(bad),undefined)
 assert.equal(daily.transmissionAddress(" team@example.invalid "),"team@example.invalid")
})
