require("tsx/cjs")
const test=require("node:test"),assert=require("node:assert/strict"),crypto=require("node:crypto")
const {isMailDecoration}=require("./email-scan.ts")
const {mailAdvice}=require("./centre/mail-advice.ts")
const {readPreview}=require("./centre/analyse.ts")
const {PDFDocument}=require("pdf-lib")
const sharp=require("sharp")
test("une signature intégrée et nommée est ignorée, jamais un petit scan ou une pièce jointe explicite",()=>{
 assert.ok(isMailDecoration({embedded:true,filename:"logo-1.png"}))
 assert.ok(isMailDecoration({embedded:true,filename:"signature001.jpg"}))
 for(const filename of ["image001.png","scan-01.jpg","photo.png","logotype.pdf"])
  assert.equal(isMailDecoration({embedded:true,filename}),false)
 assert.equal(isMailDecoration({embedded:false,filename:"signature.jpg"}),false)
})
test("lecture visuelle des petits scans et des PDF image, prévisualisation liée au propriétaire et à l'original",async t=>{
 const prior=global.fetch,env={...process.env}
 t.after(()=>{global.fetch=prior;for(const k of ["COREADMIN_AI","CoreAdmin"])if(env[k]===undefined)delete process.env[k];else process.env[k]=env[k]})
 process.env.COREADMIN_AI="enabled";process.env.CoreAdmin="clé-fictive"
 const requests=[]
 global.fetch=async (url,args)=>{
  assert.equal(url,"https://api.openai.com/v1/responses")
  const body=JSON.parse(args.body)
  assert.equal(body.store,false)
  const input=body.input[0].content
  requests.push(input)
  const pages=input.filter(i=>i.type==="input_text").map(i=>({page:JSON.parse(i.text).page,start:true,type:"facture",company:null,issuer:null,ref:null,siret:null,plate:null,amount:null,due:null,discount:null,warning:null,action:null}))
  return Response.json({status:"completed",output:[{type:"message",content:[{type:"output_text",text:JSON.stringify({pages})}]}]})
 }
 const png=await sharp({create:{width:160,height:160,channels:3,background:"white"}}).png().toBuffer()
 assert.ok(png.length<1024)
 await mailAdvice("test-a",png,"image/png")
 assert.match(requests[0][1].image_url,/^data:image\/jpeg;base64,/)
 const pdf=await PDFDocument.create()
 const img=await pdf.embedPng(png)
 pdf.addPage([160,160]).drawImage(img)
 for(let i=0;i<8;i++)pdf.addPage().drawText("Page "+i+" - "+"Document fictif pour les essais de lecture de courriers, sans destinataire et sans aucune valeur.")
 const raw=Buffer.from(await pdf.save()),file=crypto.createHash('sha256').update(raw).digest('hex')
 const preview=await mailAdvice("test-b",raw,"application/pdf",file)
 assert.equal(requests.length,3)
 assert.equal(requests[1][1].type,"input_image")
 assert.equal(JSON.parse(requests[2][0].text).page,8)
 assert.deepEqual(readPreview("test-b",file,preview).map(p=>p.page),[1,2,3,4,5,6,7,8,9])
 assert.throws(()=>readPreview("test-a",file,preview))
 assert.throws(()=>readPreview("test-b","a".repeat(64),preview))
 process.env.COREADMIN_AI="disabled"
 await assert.rejects(mailAdvice("test-c",png,"image/png"))
 assert.equal(requests.length,3)
})
