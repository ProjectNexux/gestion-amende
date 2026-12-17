import { ZodError } from "zod";
import { workspaceIdentity } from "@/lib/support/session";
import { Issue, readSupport, writeSupport } from "@/lib/support/service";
import { maxBytes } from "@/lib/support/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const json = (data:unknown,status=200) => Response.json(data,{status,headers:{
  "Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Vary":"Cookie",
}});

async function handle(request:Request) {
  try {
    const me=await workspaceIdentity();
    if (!me) return json({error:"Reconnectez-vous pour accéder au support."},401);
    if (request.method==="GET") {
      const result=await readSupport(me,new URL(request.url).searchParams);
      return result instanceof Response?result:json(result);
    }
    const origin=request.headers.get("origin");
    if (!origin || new URL(origin).host!==request.headers.get("host") ||
      (request.headers.has("sec-fetch-site") && request.headers.get("sec-fetch-site")!=="same-origin")) {
      return json({error:"Origine refusée."},403);
    }
    const size=Number(request.headers.get("content-length"));
    if (!Number.isSafeInteger(size) || size<=0 || size>maxBytes+48000)
      return json({error:"Taille de la demande invalide."},413);
    if (!request.headers.get("content-type")?.startsWith("multipart/form-data;"))
      return json({error:"Format non pris en charge."},415);
    const form=await request.formData();
    const raw=form.get("data"), image=form.get("image");
    if (typeof raw!=="string" || raw.length>25000 || (image!==null && typeof image==="string")
      || form.getAll("data").length!==1 || form.getAll("image").length>1 || [...form.keys()].some(k=>!["data","image"].includes(k)))
      return json({error:"Demande invalide."},400);
    return json(await writeSupport(me,JSON.parse(raw),image??undefined));
  } catch(error) {
    if (error instanceof Issue) return json({error:error.message},error.status);
    if (error instanceof ZodError || error instanceof SyntaxError) return json({error:"Vérifiez les champs et retirez tout secret."},400);
    return json({error:"Support momentanément indisponible. Réessayez."},503);
  }
}
export const GET=handle;
export const POST=handle;

