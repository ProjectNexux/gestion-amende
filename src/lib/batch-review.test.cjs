const test=require("node:test"),assert=require("node:assert/strict")
const fs=require("node:fs"),ts=require("typescript"),pdf=require("pdf-lib")
function load(file,deps={}){
 const out={}
 const code=ts.transpileModule(fs.readFileSync(file,"utf8"),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText
 new Function("exports","require",code)(out,n=>{if(!(n in deps))throw Error(n);return deps[n]})
 return out
}
const plan=load("src/lib/page-plan.ts")
const {splitOriginal}=load("src/lib/split-original.ts",{"./page-plan":plan,"pdf-lib":pdf})
test("pagination, fixed groups and incomplete last group",()=>{
 assert.deepEqual(plan.boundaries(["","Page 2 sur 2","Page 1 / 4","Page 2 sur 4","Mise en demeure"],0),[0,2,4])
 assert.deepEqual(plan.boundaries(Array(9).fill(""),4),[0,4,8])
 for(const starts of [[],[1],[0,2,1],[0,0],[0,4]])assert.throws(()=>plan.validatedPlan({count:4,starts,turns:[0,0,0,0]},4))
})
test("PDF split preserves original, page order, rotations and remainder",async()=>{
 const doc=await pdf.PDFDocument.create()
 for(let n=0;n<5;n++)doc.addPage([200+n,400])
 const bytes=Buffer.from(await doc.save()),original=Buffer.from(bytes)
 const parts=await splitOriginal(bytes,{starts:[0,2,4],turns:[0,90,0,0,0],count:5})
 assert.deepEqual(parts.map(p=>[p.from,p.to]),[[1,2],[3,4],[5,5]])
 assert.deepEqual(bytes,original)
 const pages=(await Promise.all(parts.map(async p=>(await pdf.PDFDocument.load(p.data)).getPages()))).flat()
 assert.deepEqual(pages.map(p=>p.getWidth()),[200,201,202,203,204])
 assert.equal(pages[1].getRotation().angle,90)
})
const selection=load("src/lib/review-selection.ts")
const updatedAt=new Date("2026-01-01"),row={id:"a",kind:"pv",company:"A",version:updatedAt.toISOString()}
function setup(overrides={}){
 let writes=[]
 const src={societe:"A",updatedAt,visibleClient:false,societesDestinataires:[],numAvis:"123",...overrides}
 const db={societe:{findMany:async()=>[{nom:"A"}]},emailScan:{findFirst:async()=>({id:"s"})},contravention:{findFirst:async()=>src,count:async()=>1,updateMany:async q=>{writes.push(q);return {count:1}}},courrier:{findFirst:async()=>({societe:"A",updatedAt,visibleClient:false,societesDestinataires:[],fileSize:5,type:"urssaf",data:{kept:true}}),updateMany:async q=>{writes.push(q);return {count:1}}}}
 const {publishReviewed}=load("src/app/courriers/a-transmettre/publish.ts",{
 "@/lib/auth":{isAdminSession:async()=>true,getUserId:async()=>"agent"},
 "@/lib/org-scope":{getVisibleSocieteFilter:async()=>({societe:{in:["A"]}})},
 "@/lib/prisma":{prisma:{$transaction:async f=>f(db)}},"@/lib/fine-delivery-status":load("src/lib/fine-delivery-status.ts"),
 "@/lib/review-selection":selection,"next/cache":{revalidatePath(){}}
 })
 return {writes,publishReviewed}
}
test("confirmation, stale records, duplicate choices and company boundaries",async()=>{
 for(const [changes,items,confirm] of [[{},[row],false],[{},[row,row],true],[{updatedAt:new Date()},[row],true],[{visibleClient:true},[row],true],[{societesDestinataires:["A"]},[row],true],[{societe:"B"},[row],true],[{},[{...row,company:"B"}],true],[{numAvis:null},[row],true]]){
  const s=setup(changes)
  assert.ok((await s.publishReviewed(items,confirm)).error)
  assert.equal(s.writes.length,0)
 }
})
test("approved mixed selection retains metadata and grants access only to assigned company",async()=>{
 const s=setup()
 assert.equal((await s.publishReviewed([row,{...row,kind:"courrier",id:"b"}],true)).count,2)
 assert.equal(s.writes[1].data.data.kept,true)
 for(const q of s.writes){assert.deepEqual(q.data.societesDestinataires,["A"]);assert.equal(q.data.visibleClient,true);assert.equal(q.where.societe,"A")}
})
