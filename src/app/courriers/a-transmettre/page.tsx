import {redirect} from "next/navigation"
export default async function Page({searchParams}:{searchParams:Promise<{lot?:string}>}){
 const {lot}=await searchParams
 redirect("/admin/traitement/tous"+(lot?"?lot="+encodeURIComponent(lot):""))
}
