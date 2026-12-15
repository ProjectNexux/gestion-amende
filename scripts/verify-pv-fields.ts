import { loadEnvConfig } from '@next/env';
loadEnvConfig(process.cwd());
async function main() {
 const { prisma } = await import('../src/lib/prisma');
 const { parseFine } = await import('../src/lib/fine-parser');
 const { commitDocumentAnalysis } = await import('../src/lib/document-import');
 try {
 const companies = await prisma.societe.findMany({where:{organizationId:'cmufmvoh40000kijafu9yiaen'},select:{nom:true}});
 const fines = await prisma.contravention.findMany({where:{societe:{in:companies.map(s=>s.nom)}},select:{id:true,rawOcrText:true,dateReceptionAvis:true,heureInfraction:true,vitesseConstatee:true,vitesseAutorisee:true,pointsRetires:true}});
 const missing: Record<string,number> = {};
 for(const fine of fines) { const p = parseFine(fine.rawOcrText ?? ''); for(const key of ['dateReceptionAvis','heureInfraction','vitesseConstatee','vitesseAutorisee','pointsRetires'] as const) if(fine[key]==null && p[key]!=null) missing[key]=(missing[key]??0)+1; }
 console.log(JSON.stringify({dossiersAudites:fines.length,champsRecuperables:missing}));
 const scan = await prisma.emailScan.findFirst({where:{societe:{in:companies.map(s=>s.nom)},fileSize:{lte:3000000}},select:{id:true,societe:true,fileName:true,fileMime:true,fileSize:true,receivedAt:true,ocrText:true}});
 if(!scan) throw Error('Aucun scan pour vérification');
 try { await prisma.$transaction(async tx=> {
 const raw = await tx.$queryRaw<{fileData:Buffer}[]>`SELECT "fileData" FROM "EmailScan" WHERE id=${scan.id}`;
 const r = await commitDocumentAnalysis(scan.id,scan.societe,{finalType:'contravention',automatic:true,fields:{dateReceptionAvis:'12/11/2026',heureInfraction:'14h32',vitesseConstatee:98,vitesseAutorisee:90,pointsRetires:null,vitesseRetenue:93,numeroTelepaiement:'TEST'},duplicate:null,duplicateAction:'creer_quand_meme',visibleClient:false,source:{...scan,fileData:raw[0].fileData}},tx);
 const saved = await tx.contravention.findUniqueOrThrow({where:{id:r.recordId!}});
 if(saved.dateReceptionAvis!=='12/11/2026'||saved.heureInfraction!=='14h32'||saved.vitesseConstatee!==98||saved.vitesseAutorisee!==90||saved.pointsRetires!==null) throw Error('Champs incomplets');
 const meta = await tx.emailScan.findUniqueOrThrow({where:{id:scan.id},select:{parsedData:true}});
 if(JSON.parse(meta.parsedData??'{}').vitesseRetenue!==93) throw Error('Compléments incomplets');
 throw Error('VERIFIED_ROLLBACK');
 },{timeout:30000}); } catch(e) {if(!(e instanceof Error)||e.message!=='VERIFIED_ROLLBACK') throw e; console.log('PV complet : enregistrement réel vérifié puis annulé, aucun envoi');}
 }finally{await prisma.$disconnect();}
}
main().catch(()=>{console.error('Échec vérification PV');process.exitCode=1;});
