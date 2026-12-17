export type Stage = "pret"|"verifier"|"bloque"|"transmis"
export type Entry = {
 id:string; kind:"pv"|"courrier"|"scan"; company:string; version:string; ref:string; label:string; file:string;
 original?:string; pages?:string; source:string; lot:string; received:string; url:string; review:string; amount:number|null; due?:string;
 method:string; active:boolean; complete:boolean; duplicate?:boolean; conflict?:boolean; visible:boolean;
 sent?:string; actor?:string; verified?:boolean; confirmedAt?:string; error?:string; urgent?:boolean; scanner?:string;
 category?:string; reviewReason?:string; aiAgrees?:boolean; suggestion?:{company?:string;ref?:string;amount?:number;due?:string}; accessMissing?:boolean
 origin?:"mail"|"manuel";analysisFailed?:boolean;hasPreview?:boolean;readable?:boolean;historyConflict?:boolean;pending?:boolean;notification?:string; ai?:string; note?:string; needsAmount?:boolean
}
export type Profile={assist?:boolean;name:string;email:string;mode:"unique"|"fixe"|"auto";size:number}
export type Panel={today?:number;rows:Entry[];clients:string[];profiles:Profile[];ai:boolean;canConfigure:boolean;events:string[];contacts:string[]}
export type Command={action:"assist"|"load"|"send"|"correct"|"profiles";items?:Entry[];profiles?:Profile[];notify?:boolean;confirmed?:boolean}
export type Reply={draft?:Entry;error?:string;message?:string;panel?:Panel}
// A warning can suppress an unsafe suggestion, never grant access or verify an identity.
export function recipientWarning(warning?: string | null) {
 const text = (warning ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
 return /destinataire|beneficiaire|recipient|entreprise|societe|identite|siret/.test(text)
   && /ambigu|contradic|plusieurs|multiple|deux|incertain|illisible|confli|doute|indetermin|incoher|non identifiable/.test(text)
}
export function needsReference(r:Pick<Entry,"kind"|"category">){
 return r.kind==="pv" || !r.category || !["document","certificat_immatriculation","carte_identite","permis_conduire","sinistre"].includes(r.category)
}
export function grade(r:Entry):{stage:Stage;reason:string}{
 if(r.visible&&r.accessMissing)return {stage:"bloque",reason:"Accès suspendu · destinataire absent"}
 if(r.sent)return {stage:"transmis",reason:r.visible?"Portail visible":"Accès retiré"}
 if(r.visible)return {stage:"bloque",reason:"Accès suspendu · visibilité sans transmission"}
 if(r.duplicate)return {stage:"bloque",reason:"Doublon probable"}
 if(r.error)return {stage:"bloque",reason:r.error}
 if(r.pending)return {stage:"verifier",reason:"Classement en cours"}
 if(r.kind==="scan")return {stage:"verifier",reason:"Classement à terminer"}
 if(!r.complete)return {stage:"bloque",reason:"Fichier absent ou incomplet"}
 if(r.conflict&&!r.verified)return {stage:"bloque",reason:"Identifiants contradictoires"}
 if(r.historyConflict&&!r.verified)return {stage:"verifier",reason:"Référence déjà vue chez un autre client"}
 if(r.reviewReason&&!r.verified)return {stage:"verifier",reason:r.reviewReason}
 if(!r.company||!r.active)return {stage:"verifier",reason:"Destinataire à confirmer"}
 if(needsReference(r)&&!r.ref.trim())return {stage:"verifier",reason:"Référence manquante"}
 if((r.needsAmount&&r.amount==null)||(r.amount!=null&&(!Number.isFinite(r.amount)||r.amount<=0)))return {stage:"verifier",reason:"Montant à vérifier"}
 if(r.due&&!validDate(r.due))return {stage:"verifier",reason:"Échéance invalide"}
 if(r.ai&&!r.aiAgrees&&!r.verified)return {stage:"verifier",reason:"Suggestion IA à contrôler"}
 if(!r.verified&&!["siret","destinataire","immatriculation"].includes(r.method))return {stage:"verifier",reason:"Attribution à confirmer"}
 return {stage:"pret",reason:r.verified?"Contrôle manuel effectué":r.aiAgrees?"IA concordante · identité vérifiée":r.ref?"Identité et référence vérifiées":"Identité vérifiée · référence facultative"}
}
// Draft only. Never change identity, overwrite an OCR value or promote a record here.
export function reviewDraft(row:Entry):Entry{
 const proposal=row.suggestion
 if(!proposal||grade(row).stage!=="verifier"||row.kind==="scan"||row.pending||row.conflict||row.historyConflict||row.verified)return row
 if(proposal.company&&row.active&&proposal.company!==row.company)return row
 return {...row,ref:row.ref||proposal.ref||"",amount:row.amount??proposal.amount??null,due:row.due||proposal.due}
}
export function exceptions(rows:Entry[]){
 return rows.filter(r=>grade(r).stage==="verifier"&&r.kind!=="scan"&&!r.pending)
  .sort((a,b)=>Number(!!b.urgent)-Number(!!a.urgent))
}
export function validDate(s:string){
 const m=/^(\d\d)\/(\d\d)\/(\d{4})$/.exec(s)
 if(!m)return false
 const d=new Date(Date.UTC(+m[3],+m[2]-1,+m[1]))
 return d.getUTCMonth()===+m[2]-1&&d.getUTCDate()===+m[1]&&d.getUTCFullYear()===+m[3]
}
export function urgent(due:string,now=Date.now()){
 if(!validDate(due))return false
 const [d,m,y]=due.split("/").map(Number)
 const today=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Paris"}).format(now)
 return Date.UTC(y,m-1,d)-Date.parse(today)<=3*86400000
}
export function checkHistory(rows:Entry[]){
 const prior=new Map<string,Set<string>>()
 const key=(r:Entry)=>r.kind+"|"+r.ref.toUpperCase().replace(/[^A-Z0-9]/g,"")
 for(const r of rows){
   if(!r.sent||!r.company||!r.ref.trim())continue
   const owners=prior.get(key(r))??new Set<string>()
   owners.add(r.company);prior.set(key(r),owners)
 }
 return rows.map(r=>{
   const owners=prior.get(key(r))
   return {...r,historyConflict:!!owners&&Array.from(owners).some(name=>name!==r.company)}
 })
}
export function markDuplicates(rows:Entry[]){
 const keys=new Map<string,number>()
 const key=(r:Entry)=>JSON.stringify([r.kind,r.company,r.ref.trim().toUpperCase().replace(/[^A-Z0-9]/g,"")])
 for(const r of rows)if(r.ref.trim()&&r.company)keys.set(key(r),(keys.get(key(r))||0)+1)
 return rows.map(r=>({...r,duplicate:!!r.duplicate||(keys.get(key(r))??0)>1}))
}
export function selection(rows:Entry[],items:Entry[]){
 if(!Array.isArray(items)||!items.length||items.length>100||new Set(items.map(i=>i.id)).size!==items.length)throw Error("Sélection invalide")
 return items.map(x=>{
 const r=rows.find(y=>y.id===x.id&&y.kind===x.kind)
 if(!r||grade(r).stage!=="pret"||r.version!==x.version||r.company!==x.company||r.ref!==x.ref||r.amount!==x.amount||r.due!==x.due||r.source!==x.source)throw Error("Dossier modifié ou non éligible")
 return r
 })
}
export function grouped<T extends {company:string}>(rows:T[]){
 const groups=new Map<string,T[]>()
 for(const r of rows)groups.set(r.company,[...groups.get(r.company)??[],r])
 return Array.from(groups.entries())
}
export function profilesValid(p:Profile[]){
 return Array.isArray(p)&&p.length<=50&&p.every(x=>(x.assist===undefined||typeof x.assist==="boolean")&&typeof x.name==="string"&&x.name.trim()&&x.name.length<=70&&typeof x.email==="string"&&/^[^\s@,;<>]+@[^\s@,;<>]+$/.test(x.email)&&["unique","auto","fixe"].includes(x.mode)&&Number.isInteger(x.size)&&x.size>=1&&x.size<=300)&&new Set(p.map(x=>x.email.toLowerCase())).size===p.length
}

