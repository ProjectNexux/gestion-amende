import {isAdminSession,requireSociete} from "@/lib/auth"
import {notFound} from "next/navigation"
import {aiConfigured} from "@/lib/centre/analyse"
import BatchImport from "./BatchImport"
export default async function Page({searchParams}:{searchParams:Promise<{scan?:string}>}){
 await requireSociete()
 if(!await isAdminSession())notFound()
 const scan=(await searchParams).scan
 return <BatchImport scan={scan} ai={aiConfigured()}/>
}
