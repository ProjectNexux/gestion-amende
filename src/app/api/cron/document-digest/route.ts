import {drain} from "@/lib/centre/outbox"
export const maxDuration=300
export async function GET(req:Request){
 const secret=process.env.CRON_SECRET
 if(!secret||req.headers.get("authorization")!=="Bearer "+secret)return new Response(null,{status:401})
 return Response.json(await drain(),{headers:{"Cache-Control":"no-store"}})
}
