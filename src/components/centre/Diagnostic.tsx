"use client"
import { useState } from "react"
import { evidence, evidenceLabels, queueReport, readyToReview, windowFor } from "@/lib/centre/diagnostic"
import type { Entry, Panel } from "@/lib/centre/rules"
import { operate } from "@/app/admin/traitement/actions"

const latest = (date: string) => date ? " · dernier le " + new Date(date).toLocaleString("fr-FR", {timeZone:"Europe/Paris",dateStyle:"short",timeStyle:"medium"}) : ""

type Props = {
  panel: Panel
  rows: Entry[]
  date: number
  opened: boolean
  change: (filter: string) => void
  filter: string
  inspect: (draft: Entry) => void
}

export function Diagnostic({panel,rows,date,opened,change,filter,inspect}: Props) {
  const report = queueReport(rows,date)
  const [results,setResults] = useState<{draft:Entry; error?:string}[]>([])
  const [busy,setBusy] = useState(false)
  const [confirm,ask] = useState<Entry[]>([])
  const current = (v:Entry) => rows.some(r=>r.id===v.id && r.version===v.version && r.source===v.source && readyToReview(r))
  const visible = results.filter(r=>current(r.draft))
  const pending = rows.filter(r=>windowFor(r,date)==="avant" && readyToReview(r) &&
    (!filter || filter===evidence(r)) && !visible.some(v=>v.draft.id===r.id))
  const next = pending.slice(0,5)
  async function analyse() {
    if (busy || !confirm.length || !confirm.every(current)) return
    setBusy(true)
    try {
      for (const row of confirm) {
        try {
          const reply = await operate({action:"assist",items:[row],confirmed:true})
          setResults(old=>[...old,{draft: reply.draft ?? row,error:reply.draft?undefined:reply.error||"Analyse non confirmée"}])
        } catch { setResults(old=>[...old,{draft:row,error:"Analyse non confirmée"}]) }
      }
    } finally {setBusy(false);ask([])}
  }
  return <details className="card min-w-0 p-4 text-sm" open={opened || !!filter || busy || !!confirm.length || !!visible.length}>
    <summary className="cursor-pointer font-semibold">Diagnostic IA · {report.total} en attente · {report.traces.absent} sans trace d’analyse</summary>
    <div className="mt-4 space-y-4">
      <p className="text-slate-600">Le statut « Prêt » exige une identité vérifiée et des données complètes. Une réponse de ChatGPT ne suffit pas. L’absence de trace ne prouve pas qu’aucun appel n’a eu lieu.</p>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
        {Object.entries(evidenceLabels).map(([key,label])=><button key={key} aria-pressed={filter===key}
          disabled={busy} className={"rounded-xl border p-3 text-left "+(filter===key?"border-brand-500 bg-brand-50":"border-slate-200")}
          onClick={()=>{ask([]);change(filter===key?"":key)}}>
          <strong className="block text-xl">{report.traces[key as keyof typeof evidenceLabels]}</strong>{label}
        </button>)}
      </div>
      <div className="space-y-1 text-slate-700">
        <p>Par e-mail · {report.origins.mail}{latest(report.latestMail)}</p>
        <p>Imports manuels · {report.origins.manuel}{latest(report.latestManual)}</p>
        {report.origins.other>0&&<p>Origine inconnue · {report.origins.other}</p>}
        <p>{report.unassigned} sans société cliente active · {report.missingRead} courriers sans indication de lisibilité · {report.verified} {report.verified===1?"prêt":"prêts"} après contrôle manuel. Ces groupes peuvent se recouper.</p>
      </div>
      <details>
        <summary className="cursor-pointer font-medium">Pourquoi les documents restent en attente</summary>
        <ul className="mt-2 grid gap-x-6 text-slate-700 md:grid-cols-2">{report.reasons.map(([label,count])=><li className="flex justify-between gap-2 border-b py-1.5" key={label}><span>{label}</span><strong>{count}</strong></li>)}</ul>
      </details>
      <div className="space-y-2 border-t pt-3">
        <h3 className="font-semibold">Reprise de l’historique · {pending.length} à analyser</h3>
        <p>Scans des jours précédents sans résultat exploitable, hors blocages et doublons. Les propositions restent temporaires jusqu’à vérification manuelle. Aucune transmission automatique.</p>
        {!panel.ai ? <p>OpenAI indisponible. Vérification manuelle possible.</p> :
          confirm.length ? <div className="space-y-2 rounded-xl border p-3">
            <p className="font-medium">Envoyer à OpenAI le texte de ces documents ou, si nécessaire, les pages de l’original pour analyse ?</p>
            <ul>{confirm.map(r=><li className="break-all" key={r.id}>{r.file} · {r.company||"À identifier"}</li>)}</ul>
            <div className="flex flex-wrap gap-2"><button className="btn-primary" disabled={busy||!confirm.every(current)} onClick={analyse}>{busy?"Analyse en cours…":"Confirmer l’analyse ("+confirm.length+")"}</button>
            <button disabled={busy} className="btn-secondary" onClick={()=>ask([])}>Annuler</button></div>
          </div> : next.length>0&&<button className="btn-secondary" onClick={()=>ask(next)}>Préparer un lot de {next.length} pour analyse</button>}
        <div aria-live="polite">{visible.map(({draft,error})=><div key={draft.id} className="flex flex-wrap items-center justify-between gap-3 border-t py-2">
          <span className="min-w-0 flex-1 break-all">{draft.file} · {error||"Proposition disponible"}</span>
          {!error&&<button className="btn-secondary" onClick={()=>inspect(draft)}>Vérifier la proposition</button>}
        </div>)}</div>
      </div>
    </div>
  </details>
}
