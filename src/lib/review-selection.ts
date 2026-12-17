export type Choice={id:string; kind:"pv"|"courrier"; company:string; version:string}
export function checkSelection(raw:unknown):raw is Choice[]{
 if(!Array.isArray(raw)||!raw.length||raw.length>100)return false
 const seen=new Set<string>()
 for(const item of raw){
  if(!item||!["pv","courrier"].includes(item.kind)||typeof item.id!=="string"||!item.id||
   typeof item.company!=="string"||!item.company.trim()||typeof item.version!=="string"||
   !Number.isFinite(Date.parse(item.version))||seen.has(item.id))return false
  seen.add(item.id)
 }
 return true
}
export function eligibleCompany(row:Choice,active:Set<string>,current:{societe:string;updatedAt:Date;visibleClient:boolean},sent:boolean){
 return !!current && !sent && !current.visibleClient && current.societe===row.company &&
  active.has(row.company) && current.updatedAt.toISOString()===row.version
}
