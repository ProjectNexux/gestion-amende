export type NoticeDoc={id:string;kind:string;label:string;ref:string;due?:string;urgent?:boolean}
export function transmissionAddress(value?:string|null){
 const address=value?.trim()
 return address&&/^[^\s@,;<>]+@[^\s@,;<>]+$/.test(address)?address:undefined
}
export type Notice={id:string;org:string;client:string;company:string;docs:NoticeDoc[];immediate:boolean;day:string}
const paris=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Paris",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",hourCycle:"h23"})
export function clock(now:Date){
 const parts=Object.fromEntries(paris.formatToParts(now).map(x=>[x.type,x.value]))
 const day=[parts.year,parts.month,parts.day].join("-")
 const closed=Number(parts.hour)>=18
 const target=closed?new Date(Date.parse(day)+86400000).toISOString().slice(0,10):day
 return {day,closed,target}
}
export function prepareNotices(org:string,client:string,company:string,docs:NoticeDoc[],now:Date,uid:()=>string){
 const {day,target}=clock(now)
 return [true,false].flatMap(immediate=>{
 const items=docs.filter(d=>!!d.urgent===immediate).map(({id,kind,label,ref,due})=>({id,kind,label,ref,due}))
 return items.length?[{org,client,company,docs:items,id:uid(),immediate,day:immediate?day:target}]:[]
 })
}
export function dueGroups(queue:Notice[],now:Date){
 const {day,closed}=clock(now)
 const groups=new Map<string,Notice[]>()
 for(const n of queue){
 if(!n.immediate&&(!closed||n.day>day))continue
 const key=JSON.stringify([n.org,n.client,n.immediate?"urgent":"daily",n.immediate?n.id:day])
 const group=groups.get(key)??[]
 group.push(n);groups.set(key,group)
 }
 return [...groups].sort((a,b)=>Number(b[1][0].immediate)-Number(a[1][0].immediate))
}
export function summary(docs:NoticeDoc[],immediate:boolean){
 const message=docs.map(d=>d.label+(d.ref?" · "+d.ref:"")+(d.due?" · échéance "+d.due:"")).join("\n")
 return {titre:(immediate?"Urgent":"Récapitulatif quotidien")+" · "+docs.length+(docs.length>1?" documents disponibles":" document disponible"),message}
}
