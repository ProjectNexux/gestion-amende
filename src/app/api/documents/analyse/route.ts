import {isAdminSession} from "@/lib/auth"
import {requireOrganizationId} from "@/lib/org-scope"
import {analyse} from "@/lib/centre/analyse"
export const maxDuration=90
export async function POST(req:Request){
 if(!await isAdminSession())return Response.json({error:"Accès refusé"},{status:403})
 const org=await requireOrganizationId()
 return analyse(org,req)
}
