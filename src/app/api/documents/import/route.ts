import { retrieveUpload, removeUpload } from "@/lib/document-upload-storage";
import { processPendingEmailScans } from "@/lib/email-process";
import { after, NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSociete, getUserId, isAdminSession } from "@/lib/auth";
import { getVisibleSocieteNames } from "@/lib/org-scope";
import { serverOcr } from "@/lib/server-ocr";
import { analyzeDocumentText, findPotentialDuplicate, fileHash, RECLASS_OPTIONS } from "@/lib/document-import";
import { recognizeScanSociete } from "@/lib/societe-detector";
import { classifyDocument } from "@/lib/document-classifier";
import { findImmat } from "@/lib/fine-parser";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const ACCEPTED_MIMES = new Set(["application/pdf", "image/jpeg", "image/jpg", "image/png"]);
const MAX_FILE_SIZE = 25 * 1024 * 1024;

function sanitizeFilename(name: string): string {
  return name.replace(/[^\w.\-]/g, "_").slice(0, 200);
}

export async function POST(req: NextRequest) {
  const societe = await requireSociete();
  const userId = await getUserId();

  const formData = await req.formData();
  const queueOnly = formData.get("queue") === "true";
  let file = formData.get("file");
  let temporaryPath: string | undefined;
  const ticket = formData.get("uploadTicket");
  if (typeof ticket === "string") {
    try {
      const uploaded = await retrieveUpload(ticket, userId, societe);
      file = uploaded.file;
      temporaryPath = uploaded.path;
    } catch {
      return NextResponse.json({ error: "Impossible de récupérer le fichier envoyé. Réessayez l’envoi." }, { status: 400 });
    }
  }
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Aucun fichier reçu." }, { status: 400 });
  }

  let mime = file.type;
  if (mime === "image/jpg") mime = "image/jpeg";
  if (!ACCEPTED_MIMES.has(mime)) {
    return NextResponse.json({ error: "Format non pris en charge. Utilisez PDF, JPG ou PNG." }, { status: 400 });
  }
  if (file.size === 0) {
    return NextResponse.json({ error: "Le fichier est vide." }, { status: 400 });
  }
  if (file.size > MAX_FILE_SIZE) {
    return NextResponse.json({ error: `Le fichier dépasse ${MAX_FILE_SIZE / (1024 * 1024)} Mo.` }, { status: 400 });
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const hash = fileHash(buffer);

  const lot=formData.get("lot");
  if((lot!=null||formData.has("pagePlan"))&&formData.get("previewConfirmed")!=="true"){
    return NextResponse.json({error:"Validez la prévisualisation du lot avant import."},{status:400})
  }
  if(lot!=null&&(typeof lot!=="string"||!/^([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/.test(lot)||!queueOnly||!await isAdminSession()))return NextResponse.json({error:"Lot invalide."},{status:400});
  let preview:import("@/lib/centre/analyse").Insight[]=[]
  const insights=formData.get("insights")
  if(insights!=null){
    try{
      if(!lot||typeof insights!=="string"||insights.length>1800000)throw Error()
      const org=await (await import("@/lib/org-scope")).requireOrganizationId()
      preview=(await import("@/lib/centre/analyse")).readPreview(org,hash,JSON.parse(insights))
      const count=mime==="application/pdf"?(await (await import("pdf-lib")).PDFDocument.load(buffer)).getPageCount():1
      if(preview.length!==count)throw Error()
    }catch{return NextResponse.json({error:"Analyse invalide. Relancez la prévisualisation."},{status:400})}
  }
  let scan;
  try {
    // Duplicate signal #1 (cheapest, checked first — see spec §13): identical file already imported.
    const existingByHash = await prisma.emailScan.findFirst({ where: { fileHash: hash, societe }, select: { id: true, fileName: true, status: true, contraventionId: true, courrierId: true, receivedAt: true } });
    if (existingByHash) {
      if (temporaryPath) await removeUpload(temporaryPath).catch(() => {});
      if (queueOnly) return NextResponse.json({ duplicateFile: true });
      return NextResponse.json({
        duplicateFile: true,
        existingScan: {
          id: existingByHash.id,
          fileName: existingByHash.fileName,
          status: existingByHash.status,
          contraventionId: existingByHash.contraventionId,
          courrierId: existingByHash.courrierId,
          receivedAt: existingByHash.receivedAt,
        },
      });
    }

    const plan = formData.get("pagePlan");
    if (plan != null) {
      if (!queueOnly || mime !== "application/pdf" || !userId || !(await isAdminSession()) || typeof plan !== "string" || plan.length > 5000) {
        return NextResponse.json({error:"Import découpé non autorisé."},{status:403});
      }
      const {splitOriginal}=await import("@/lib/split-original");
      const parts=await Promise.resolve().then(()=>splitOriginal(buffer,JSON.parse(plan))).catch(()=>null);
      if(!parts)return NextResponse.json({error:"PDF non découpable (annotations, formulaire, taille ou pages). Aucun import. Vérifiez le fichier."},{status:400});
      const {partAdvice}=await import("@/lib/centre/analyse")
      const key="lot-"+(lot||crypto.randomUUID())+"-"+crypto.randomUUID();
      const name=sanitizeFilename(file.name).slice(0,145);
      const ids=await prisma.$transaction(async tx=>{
        const archive=await tx.emailScan.create({data:{
          societe,importedByUserId:userId,origine:"manuel",status:"bundle_original",messageId:key,
          fileName:name,fileData:buffer,fileHash:hash,fileSize:buffer.length,fileMime:mime,parsedData:plan
        },select:{id:true}});
        const ids:string[]=[];
        for(const part of parts){
          const saved=await tx.emailScan.create({data:{
            societe,importedByUserId:userId,origine:"manuel",status:"received",messageId:key+"-pages-"+part.from+"-"+part.to,
            fileName:name.replace(/\.pdf$/i,"")+"-p"+part.from+"-"+part.to+".pdf",
            fileData:part.data,fileHash:fileHash(part.data),fileSize:part.data.length,fileMime:mime,
            parsedData:partAdvice(preview,part.from,part.to,JSON.parse(plan).order),
            subject:"Original "+archive.id+" · pages "+part.from+" à "+part.to
          },select:{id:true}});
          ids.push(saved.id)
        }
        return ids;
      },{timeout:60000});
      if(temporaryPath)await removeUpload(temporaryPath).catch(()=>{});
      after(async()=>{for(const id of ids)await processPendingEmailScans(id)});
      return NextResponse.json({id:ids[0],parts:ids.length,status:"received"},{status:201});
    }

    scan = await prisma.emailScan.create({
      data: {
        societe,
        messageId: lot ? "lot-"+lot+"-"+crypto.randomUUID() : `manual-${hash.slice(0, 16)}-${Date.now()}`,
        fileName: sanitizeFilename(file.name || "document"),
        fileHash: hash,
        fileMime: mime,
        fileSize: file.size,
        fileData: buffer,
        status: queueOnly ? "received" : "processing",
        origine: "manuel",
        importedByUserId: userId,
        parsedData:preview.length?JSON.stringify({preview}):undefined,
      },
    });
  } catch (reason) {
    if(reason && typeof reason==='object' && 'code' in reason && reason.code==='P2002')return NextResponse.json({error:'Doublon dans le lot ou document déjà enregistré. Aucun nouvel import pour ce fichier.'},{status:409});
    // Most likely a transient DB connectivity issue — surfaced as a clean JSON error instead of
    // letting Next's default error page (non-JSON) reach the client and break res.json().
    return NextResponse.json({ error: "Impossible de contacter la base de données. Réessayez dans quelques instants." }, { status: 503 });
  }

  if (temporaryPath) await removeUpload(temporaryPath).catch(() => {});

  // Bulk uploads persist each original immediately; the shared worker analyses it later.
  if (queueOnly) {
    const scanId = scan.id;
    after(async () => { await processPendingEmailScans(scanId); });
    return NextResponse.json({ id: scan.id, status: "received" }, { status: 201 });
  }

  try {
    const ocrText = await serverOcr(buffer, mime);

    if (!ocrText || ocrText.replace(/\s/g, "").length < 10) {
      await prisma.emailScan.update({
        where: { id: scan.id },
        data: { status: "error", errorMessage: "Texte extrait insuffisant malgré OCR. Document illisible ou vide.", ocrText: ocrText || null, processedAt: new Date() },
      });
      return NextResponse.json({ id: scan.id, status: "error", error: "Document illisible ou vide malgré l'OCR." }, { status: 200 });
    }

    // Sociétés list only needed by admins (2026-09-01, "envoyer vers l'espace client" feature) —
    // lets the review step offer a target-société picker so the record can be filed directly
    // under the concerned client's société instead of always staying under the admin's own.
    const isAdmin = await isAdminSession();
    const visibleNames = await getVisibleSocieteNames();
    const societes = isAdmin ? (visibleNames === "all-own-societe" ? [] : visibleNames) : [];
    // Destinataire auto-detection (2026-09-02): scans the OCR text for a real mention of one of
    // the known sociétés' names so the document is filed under the correct client right away
    // instead of always defaulting to the uploader's own société. Admin-only (same list as above).
    const candidates = isAdmin && societes.length ? await prisma.societe.findMany({ where: { nom: { in: societes }, isOrganizationHome: false, disabledAt: null, archivedAt: null }, select: { nom: true, siret: true, siren:true, addressLine1:true, postalCode:true, tradeName: true } }) : [];
    const plate = classifyDocument(ocrText).type === "contravention" ? findImmat(ocrText) : undefined;
    const plateOwners = plate && candidates.length ? await prisma.vehicule.findMany({ where: { immatriculation: plate, societe: { in: candidates.map(candidate => candidate.nom) } }, select: { societe: true } }) : [];
    const recognition = recognizeScanSociete(ocrText, candidates, plateOwners.map(vehicle => vehicle.societe), scan.fileName);
    const detectedSociete = recognition.societe;
    const analysis = analyzeDocumentText(ocrText, detectedSociete ?? societe);
    const duplicate = await findPotentialDuplicate(analysis, detectedSociete ?? societe);
    await prisma.emailScan.update({
      where: { id: scan.id },
      data: { status: "analyzed", ocrText, parsedData: JSON.stringify({ analysis, duplicate, societeRecognition: recognition }), processedAt: new Date() },
    });

    return NextResponse.json({
      id: scan.id,
      status: "analyzed",
      fileName: scan.fileName,
      fileMime: scan.fileMime,
      fileSize: scan.fileSize,
      analysis,
      duplicate,
      reclassOptions: RECLASS_OPTIONS,
      societes,
      defaultSociete: societe,
      detectedSociete,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Erreur d'analyse inconnue.";
    await prisma.emailScan.update({ where: { id: scan.id }, data: { status: "error", errorMessage: message, processedAt: new Date() } });
    // The document is never lost: the EmailScan row (with its original file) stays in DB as
    // "error" even though analysis failed — see spec §15.
    return NextResponse.json({ id: scan.id, status: "error", error: message }, { status: 200 });
  }
}
