import type { Prisma } from "@prisma/client";
import { createHash } from "node:crypto";
import sharp from "sharp";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import type { Identity } from "./session";
import { imageTypes, maxBytes, pageContext, sensitive } from "./types";

export class Issue extends Error {
  constructor(public status: number, message: string) { super(message); }
}
function missing(): never { throw new Issue(404, "Élément introuvable."); }
const number = z.coerce.number().int().positive().max(2147483647);
const status = z.enum(["new", "progress", "resolved", "closed"]);
const text = (max: number) => z.string().trim().min(1).max(max).refine(s => !sensitive(s));
const nonce = z.string().uuid();
const command = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create"), nonce, title: text(150), description: text(6000),
    severity: z.enum(["blocking","annoying","minor"]), page: z.string().max(160).transform(pageContext),
    browser: z.enum(["Chrome","Firefox","Safari","Opera","Edge","Autre"]),
    viewport: z.string().regex(/^[1-9]\d{0,4} × [1-9]\d{0,4}$/) }).strict(),
  z.object({ action: z.literal("reply"), nonce, number, body: text(4000) }).strict(),
  z.object({ action: z.literal("status"), nonce, number, status }).strict(),
  z.object({ action: z.literal("read"), number, events: z.array(z.string().cuid()).min(1).max(200) }).strict(),
  z.object({ action: z.literal("preferences"), pinned: z.boolean(), theme: z.enum(["light","dark","system"]),
    secondary: z.string().regex(/^#[0-9a-f]{6}$/i).optional() }).strict(),
]);
function scope(me: Identity, global: boolean): Prisma.SupportTicketWhereInput {
  if (global && !me.support) missing();
  return global ? {} : { authorId: me.id, companyId: me.companyId, organizationId: me.org };
}
function inbox(me: Identity): Prisma.TicketNotificationWhereInput {
  return { event: { actorId: { not: me.id } }, OR: [
    { recipientId: me.id, event: { ticket: scope(me, false) } },
    ...(me.support ? [{ recipientId: null }] : []),
  ] };
}
const fields = { number: true, title: true, status: true, severity: true, createdAt: true } as const;
const names = { company: { select: { nom: true } }, author: { select: { nom: true, prenom: true } } } as const;
const eventFields = { id: true, support: true, body: true, createdAt: true, kind: true } as const;
const unseen = (me: Identity) => prisma.ticketNotification.count({ where: { ...inbox(me), readAt: null } });

export async function readSupport(me: Identity, params: URLSearchParams) {
  const view = params.get("view");
  if (view === "badge") return { count: await unseen(me) };
  const page = z.coerce.number().int().min(0).max(100000).parse(params.get("page") || 0);
  const take = 25;
  if (view === "inbox") {
    const rows = await prisma.ticketNotification.findMany({ where: inbox(me), orderBy: [{createdAt:"desc"},{eventId:"desc"}],
      skip: page * take, take: take + 1,
      select: { eventId: true, readAt: true, createdAt: true, event: { select: { kind: true, ticket: { select: { number:true, title:true } } } } } });
    return { rows: rows.slice(0,take), more: rows.length > take, count: await unseen(me) };
  }
  if (view === "mine" || view === "all") {
    const global = view === "all";
    const where = scope(me,global);
    if (params.get("status")) where.status = status.parse(params.get("status"));
    const rows = await prisma.supportTicket.findMany({ where, skip: page * take, take: take + 1,
      select: { ...fields, ...(global ? names : {}) }, orderBy: [{ updatedAt:"desc" },{ number:"desc" }] });
    return { rows: rows.slice(0,take), more: rows.length > take };
  }
  const id = number.parse(params.get("number"));
  const where = { number: id, ...scope(me,me.support) };
  if (view === "image") {
    const image = await prisma.ticketImage.findFirst({ where: { ticketNumber:id, ticket:where }, select: { content:true, mime:true } });
    if (!image) missing();
    return new Response(new Uint8Array(image.content), { headers: {
      "Content-Type": image.mime, "X-Content-Type-Options":"nosniff", "Content-Disposition":"inline",
      "Content-Security-Policy":"default-src 'none'; sandbox", "Cross-Origin-Resource-Policy":"same-origin",
      "Cache-Control":"private, no-store", "Vary":"Cookie",
    } });
  }
  if (view !== "ticket") missing();
  const ticket = await prisma.supportTicket.findFirst({ where, select: { ...fields, authorId:true,
    ...(me.support ? names : {}), description:true, page:true, browser:true, viewport:true, image:{select:{mime:true}},
    events:{select:eventFields, orderBy:[{createdAt:"asc"},{id:"asc"}]} } });
  if (!ticket) missing();
  const pending = await prisma.ticketNotification.findMany({ where: { ...inbox(me), readAt:null,
    eventId:{in:ticket.events.map(e=>e.id)} }, select:{eventId:true},take:200 });
  const {authorId,...data} = ticket;
  return {...data, own:authorId===me.id, unread:pending.map(n=>n.eventId)};
}

async function screenshot(file: File) {
  if (!file.size || file.size > maxBytes || !imageTypes.includes(file.type)) throw new Issue(400,"Image PNG, JPEG ou WebP de 3 Mo maximum.");
  try {
    const decoder = sharp(Buffer.from(await file.arrayBuffer()), { failOn:"warning", limitInputPixels:24000000 });
    const m = await decoder.metadata();
    if (!["png","jpeg","webp"].includes(m.format) || file.type !== "image/"+m.format || (m.pages ?? 1) !== 1) throw Error();
    // Decode and re-encode instead of trusting the extension or retaining EXIF/location.
    const content = await decoder.rotate().resize({width:4096,height:4096,fit:"inside",withoutEnlargement:true})
      .webp({quality:90}).toBuffer();
    if (content.byteLength > maxBytes) throw Error();
    return {content, mime:"image/webp"};
  } catch { throw new Issue(400,"Capture invalide ou trop grande une fois décodée."); }
}

export async function writeSupport(me: Identity, input: unknown, file?: File) {
  const cmd = command.parse(input);
  if (file && cmd.action !== "create") throw new Issue(400,"Pièce jointe inattendue.");
  if (cmd.action === "preferences") {
    if (cmd.secondary && !me.canStyle) missing();
    const data = {theme:cmd.theme,pinned:cmd.pinned};
    await prisma.$transaction(async tx => {
      await tx.displayPreference.upsert({where:{userId:me.id},create:{...data,userId:me.id},update:data});
      if (cmd.secondary) await tx.workspaceStyle.upsert({where:{companyId:me.companyId},
        create:{companyId:me.companyId,secondary:cmd.secondary},update:{secondary:cmd.secondary}});
    });
    return {saved:true};
  }
  if (cmd.action === "read") {
    await prisma.ticketNotification.updateMany({where:{...inbox(me),readAt:null,eventId:{in:cmd.events},
      AND:{event:{ticket:{number:cmd.number,...scope(me,me.support)}}}},data:{readAt:new Date()}});
    return {count:await unseen(me)};
  }
  if (cmd.action === "status" && !me.support) missing();
  const body = cmd.action==="create" ? "" : cmd.action==="reply" ? cmd.body : cmd.status;
  const hash = createHash("sha256").update(JSON.stringify({...cmd,nonce:undefined}));
  if (file) {
    if (file.size > maxBytes) throw new Issue(400,"Capture trop volumineuse.");
    hash.update(Buffer.from(await file.arrayBuffer()));
  }
  const fingerprint = hash.digest("hex");
  return prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(1768,hashtext(${me.id}))`;
    const old = await tx.ticketEvent.findFirst({where:{actorId:me.id,OR:[{nonce:cmd.nonce},
      ...(cmd.action === "status" ? [] : [{fingerprint,createdAt:{gte:new Date(Date.now()-45000)}}])]},
      select:{ticketNumber:true,fingerprint:true,ticket:{select:{authorId:true,companyId:true,organizationId:true}}}});
    if (old) {
      if (!me.support && (old.ticket.authorId!==me.id || old.ticket.companyId!==me.companyId || old.ticket.organizationId!==me.org)) missing();
      if (old.fingerprint!==fingerprint) throw new Issue(409,"Cet envoi a déjà été traité. Actualisez le ticket.");
      return {number:old.ticketNumber,duplicate:true};
    }
    const createdAt = {gte:new Date(Date.now()-60000)};
    if (await tx.ticketEvent.count({where:{actorId:me.id,createdAt,...(cmd.action==="create"?{kind:"created"}:{})}}) >= (cmd.action==="create"?5:30)) {
      throw new Issue(429,"Trop de demandes. Réessayez dans une minute.");
    }
    let id: number;
    let recipientId: string | null = null;
    let asSupport = false;
    if (cmd.action==="create") {
      const image = file ? await screenshot(file) : undefined;
      const {action,nonce,...data}=cmd;
      const ticket = await tx.supportTicket.create({data:{...data,authorId:me.id,companyId:me.companyId,
        organizationId:me.org,image:image?{create:image}:undefined},select:{number:true}});
      id=ticket.number;
    } else {
      id=cmd.number;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(1769,${id}::int)`;
      const where={...scope(me,me.support),number:id};
      const ticket=await tx.supportTicket.findFirst({where,select:{authorId:true,status:true}});
      if (!ticket) missing();
      if (cmd.action==="status" && cmd.status===ticket.status) return {number:id,duplicate:true};
      asSupport=me.support && (ticket.authorId!==me.id || cmd.action==="status");
      if (asSupport) recipientId=ticket.authorId;
      await tx.supportTicket.update({where,data:{updatedAt:new Date(),...(cmd.action==="status"?{status:cmd.status}:{})}});
    }
    const notify = recipientId!==me.id && (recipientId!==null || !me.support);
    await tx.ticketEvent.create({data:{ticketNumber:id,actorId:me.id,nonce:cmd.nonce,fingerprint,
      kind:cmd.action==="create"?"created":cmd.action,body,support:asSupport,
      notification:notify?{create:{recipientId}}:undefined}});
    return {number:id};
  }, {timeout:15000});
}

