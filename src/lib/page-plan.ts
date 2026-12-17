export type PagePlan = { order?:number[]; count:number; starts:number[]; turns:number[] }
export function validatedPlan(raw:unknown, count:number):PagePlan {
 const p=raw as PagePlan
 if(!p || (p.order!==undefined&&(!Array.isArray(p.order)||p.order.length!==count||new Set(p.order).size!==count||p.order.some(i=>!Number.isInteger(i)||i<0||i>=count)))|| !Number.isInteger(count)||count<1||count>500||p.count!==count||
 !Array.isArray(p.starts)||p.starts[0]!==0||p.starts.length>200||
 p.starts.some((v,i)=>!Number.isInteger(v)||v<0||v>=count||(i>0&&v<=p.starts[i-1]))||
 !Array.isArray(p.turns)||p.turns.length!==count||p.turns.some(t=>![0,90,180,270].includes(t)))throw Error("Découpage invalide")
 return p
}
export function boundaries(texts:string[],every:number){
 return texts.flatMap((s,i)=>{
  if(i===0)return [0]
  if(every)return i%every===0?[i]:[]
  const text=s.replace(/\s+/g," ").trim()
  const page=text.match(/\bpage\s*(\d+)\s*(?:sur|\/)\s*\d+/i)
  if(page)return Number(page[1])===1?[i]:[]
  return /\b(?:avis de contravention|mise en demeure|avis de paiement|facture\s+(?:n°|numéro|nº)|avis d.imposition)\b/i.test(text.slice(0,350))?[i]:[]
 })
}
export function movePage(plan:PagePlan,from:number,to:number){
 validatedPlan(plan,plan.count)
 if(![from,to].every(n=>Number.isInteger(n)&&n>=0&&n<plan.count)||from===to)return plan
 const groups=plan.starts.map((start,i)=>Array.from({length:(plan.starts[i+1]??plan.count)-start},(_,j)=>start+j))
 const a=groups.find(g=>g.includes(from))!,b=groups.find(g=>g.includes(to))!
 a.splice(a.indexOf(from),1)
 b.splice(b.indexOf(to)+(from<to?1:0),0,from)
 const positions=groups.flat()
 const starts=groups.filter(g=>g.length).map(g=>positions.indexOf(g[0]))
 return {...plan,starts,order:positions.map(i=>plan.order?.[i]??i),turns:positions.map(i=>plan.turns[i])}
}
export function nearlyBlank(pixels:Uint8ClampedArray){
 let dark=0
 for(let i=0;i<pixels.length;i+=4)if(pixels[i+3]>100&&pixels[i]+pixels[i+1]+pixels[i+2]<660)dark++
 return dark<Math.max(4,pixels.length/8000)
}
export function markers(text:string){
 const ref=text.match(/(?:réf(?:érence)?\.?|(?:avis|dossier|facture)\s+n[°º])\s*[:\-]?\s*([A-Z0-9][A-Z0-9-]{3,})/i)?.[1]
 const company=text.match(/(?:destinataire|redevable|siret)\s*:\s*([^\n;]{3,60})/i)?.[1]
 return {ref,company}
}
