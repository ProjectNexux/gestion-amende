import Centre from "@/components/centre/Centre"
import {loadCentre} from "@/lib/centre/load"
import {requireSociete,isAdminSession} from "@/lib/auth"
import {notFound} from "next/navigation"
export const dynamic="force-dynamic"
export default async function Page({params,searchParams}:{params:Promise<{vue:string}>;searchParams:Promise<{lot?:string;premier?:string}>}){
 await requireSociete()
 const {vue}=await params
 if(!await isAdminSession()||!["pret","verifier","bloque","transmis","lots","scanners","tous"].includes(vue))notFound()
 const {lot,premier}=await searchParams
 return <Centre initial={await loadCentre()} view={vue} lot={lot} openBlocked={vue==="bloque"&&premier==="1"}/>
}
