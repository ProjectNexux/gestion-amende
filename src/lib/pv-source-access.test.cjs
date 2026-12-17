const { harness } = require('./automatic-filing-test-helper.cjs');
const names = harness('').load('@/lib/fine-file-name');
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
function setup({admin=false,ownOrg=false,shared=false,archive=false}={}) {
 const exports={},queries=[]; let read=false;
 const filter={visibleClient:true,OR:[{societesDestinataires:{has:'Client'}}]};
 class Response {constructor(body,options){this.body=body;this.status=200;this.options=options;} static json(body,options){return {body,...options};}}
 const mocks={'@/lib/scan-file-name':harness('').load('@/lib/scan-file-name'),'@/lib/fine-file-name':names,'next/server':{NextResponse:Response},'@/lib/auth':{getSociete:async()=> 'Client',isAdminSession:async()=>admin},'@/lib/org-scope':{isSocieteVisible:async()=>ownOrg},'@/lib/client-document-access':{clientDocumentFilter:()=>filter},'@/lib/prisma':{prisma:{emailScan:{findUnique:async()=>({status:archive?'bundle_original':'created',societe:'Mon espace',fileName:'PV.pdf',fileMime:'application/pdf',contraventionId:'pv'})},contravention:{findUnique:async()=>({numDossier:'PV-001'}),findFirst:async q=>{queries.push(q);return shared?{id:'pv'}:null;}},$queryRaw:async()=>{read=true;return[{fileData:Buffer.from('PDF')}];}}}};
 const js=ts.transpileModule(fs.readFileSync('src/app/api/scan-email/[id]/route.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
 vm.runInNewContext(js,{exports,require:n=>mocks[n],Uint8Array,Buffer,ReadableStream});
 return{run:()=>exports.GET({nextUrl:new URL('https://example.com/api/scan-email/scan')},{params:Promise.resolve({id:'scan'})}),queries,get read(){return read;}};
}
test('recipient can read original PV after company transmission without changing scan ownership',async()=>{const s=setup({shared:true});const reply=await s.run();assert.equal(reply.status,200);assert.equal(await new Response(reply.body).text(),"PDF");assert.equal(s.queries[0].where.visibleClient,true);assert.equal(s.read,true);});
test('unshared PV bytes are never loaded for another client',async()=>{const s=setup();assert.equal((await s.run()).status,404);assert.equal(s.read,false);});
test('administrator access stays limited to own organization',async()=>{const s=setup({admin:true});assert.equal((await s.run()).status,404);assert.equal(s.read,false);const allowed=setup({admin:true,ownOrg:true});assert.equal((await allowed.run()).status,200);});

test('batch originals are never exposed to recipients',async()=>{const s=setup({shared:true,archive:true});assert.equal((await s.run()).status,404);assert.equal(s.read,false);});
