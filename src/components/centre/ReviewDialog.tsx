"use client"

import { useEffect, useRef, useState, type ReactNode } from "react"
import { ChevronLeft, ChevronRight, Download, FileWarning, Minus, Plus, RotateCw, X } from "lucide-react"
import type { PDFDocumentProxy, PDFDocumentLoadingTask, RenderTask } from "pdfjs-dist"
import type { Entry } from "@/lib/centre/rules"

type FileView = { pdf: PDFDocumentProxy } | { image: HTMLImageElement }

function Preview({ url, firstPage, name }: { url: string; firstPage: number; name: string }) {
  const scroller = useRef<HTMLDivElement>(null)
  const paper = useRef<HTMLDivElement>(null)
  const [file, setFile] = useState<FileView>()
  const [error, fail] = useState("")
  const [attempt, retry] = useState(0)
  const [page, setPage] = useState(1)
  const [zoom, setZoom] = useState(100)
  const [turn, rotate] = useState(0)
  const [width, setWidth] = useState(0)
  const [pending, setPending] = useState(true)
  const count = file && "pdf" in file ? file.pdf.numPages : 1

  useEffect(() => {
    const area = scroller.current!
    const observer = new ResizeObserver(() => setWidth(area.clientWidth))
    observer.observe(area)
    return () => observer.disconnect()
  }, [])

  // Only the active piece is fetched, via the existing authenticated route.
  // Never rely on the uploaded extension (a scan may have been renamed).
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    let task: PDFDocumentLoadingTask | undefined
    let objectURL: string | undefined
    setPending(true)
    fail("")
    setFile(undefined)
    setPage(1)
    async function read() {
      const response = await fetch(url, { signal, mode: "same-origin", credentials: "same-origin", cache: "no-store", redirect: "error" })
      if (!response.ok) throw Error()
      const blob = await response.blob()
      const head = await blob.slice(0, 1024).text()
      if (signal.aborted) return
      if (blob.type.startsWith("application/pdf") || head.includes("%PDF-")) {
        const [pdfjs, data] = await Promise.all([import("pdfjs-dist"), blob.arrayBuffer()])
        if (signal.aborted) return
        pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs"
        task = pdfjs.getDocument({ data: new Uint8Array(data), isEvalSupported: false })
        const pdf = await task.promise
        if (!signal.aborted) {
          setPage(firstPage >= 1 && firstPage <= pdf.numPages ? firstPage : 1)
          setFile({ pdf })
        }
      } else {
        const image = new Image()
        objectURL = URL.createObjectURL(blob)
        image.src = objectURL
        await image.decode()
        if (!signal.aborted) setFile({ image })
      }
    }
    read().catch(() => {
      if (!signal.aborted) fail("Aperçu indisponible. Vérifiez le fichier ou réessayez.")
    })
    return () => {
      controller.abort()
      if (objectURL) URL.revokeObjectURL(objectURL)
      void task?.destroy().catch(() => {})
    }
  }, [url, firstPage, attempt])

  // Stage each page off-screen to avoid showing a different scan or a partial
  // render. Zoom is relative to the pane width, even on high-resolution scans.
  useEffect(() => {
    if (!file || !width) return
    const host = paper.current!
    const area = scroller.current!
    let cancelled = false
    let render: RenderTask | undefined
    const old = host.firstElementChild
    const focusX = old ? (area.scrollLeft + area.clientWidth / 2) / old.clientWidth : 0
    const focusY = old ? (area.scrollTop + area.clientHeight / 2) / old.clientHeight : 0
    setPending(true)
    async function paint(file: FileView) {
      const pdfPage = "pdf" in file ? await file.pdf.getPage(page) : null
      if (cancelled) return
      const angle = ((pdfPage?.rotate || 0) + turn) % 360
      const base = pdfPage?.getViewport({scale: 1, rotation: angle})
      const image = "image" in file ? file.image : null
      const w = base?.width ?? (turn % 180 ? image!.naturalHeight : image!.naturalWidth)
      const h = base?.height ?? (turn % 180 ? image!.naturalWidth : image!.naturalHeight)
      const cssWidth = Math.max(100, width - 24) * zoom / 100
      const scale = Math.min(cssWidth * Math.min(Math.max(devicePixelRatio || 1, 1.5), 2) / w,
        Math.sqrt(10000000 / (w * h)), 8192 / Math.max(w, h))
      const canvas = document.createElement("canvas")
      canvas.width = Math.max(1, Math.round(w * scale))
      canvas.height = Math.max(1, Math.round(h * scale))
      canvas.style.width = Math.round(cssWidth) + "px"
      canvas.setAttribute("role", "img")
      canvas.setAttribute("aria-label", name + " · page " + page)
      const ctx = canvas.getContext("2d")
      if (!ctx) throw Error()
      if (pdfPage) {
        const viewport = pdfPage.getViewport({scale, rotation: angle})
        render = pdfPage.render({canvasContext: ctx, viewport})
        await render.promise
        if (!cancelled) pdfPage.cleanup()
      } else if (image) {
        ctx.translate(canvas.width / 2, canvas.height / 2)
        ctx.rotate(turn * Math.PI / 180)
        ctx.scale(scale, scale)
        ctx.drawImage(image, -image.naturalWidth / 2, -image.naturalHeight / 2)
      }
      if (cancelled) return
      host.replaceChildren(canvas)
      area.scrollLeft = focusX * canvas.clientWidth - area.clientWidth / 2
      area.scrollTop = focusY * canvas.clientHeight - area.clientHeight / 2
      setPending(false)
    }
    paint(file).catch(() => {
      if (!cancelled) {
        host.replaceChildren()
        fail("Impossible d’afficher cette page.")
      }
    })
    return () => { cancelled = true; render?.cancel() }
  }, [file, width, page, turn, zoom, name])

  function navigate(next: number) {
    paper.current?.replaceChildren()
    setPending(true)
    setPage(next)
  }
  return <section className="scan-pane" aria-label="Aperçu du document">
    <div className="scan-tools">
      <div>
        <button type="button" aria-label="Page précédente" disabled={page <= 1 || !!error} onClick={() => navigate(page - 1)}><ChevronLeft size={17}/></button>
        <span aria-live="polite">{page} / {count}</span>
        <button type="button" aria-label="Page suivante" disabled={page >= count || !!error} onClick={() => navigate(page + 1)}><ChevronRight size={17}/></button>
      </div>
      <div>
        <button type="button" aria-label="Réduire le zoom" disabled={zoom <= 50} onClick={() => setZoom(z => z - 25)}><Minus size={16}/></button>
        <button type="button" className="scan-fit" aria-label="Ajuster à la largeur" title="Ajuster à la largeur" onClick={() => setZoom(100)}>{zoom} %</button>
        <button type="button" aria-label="Agrandir le document" disabled={zoom >= 300} onClick={() => setZoom(z => z + 25)}><Plus size={16}/></button>
      </div>
      <div>
        <button type="button" title="Pivoter" aria-label="Pivoter de 90 degrés" onClick={() => rotate(t => (t + 90) % 360)}><RotateCw size={16}/></button>
        <a aria-label="Télécharger l’original" title="Télécharger l’original" href={url + "?download=1"} download><Download size={16}/></a>
      </div>
    </div>
    <div className="scan-surface">
      <div ref={scroller} tabIndex={0} role="region" aria-label="Document à parcourir" className="scan-scroll" aria-busy={!error && pending}>
        <div className="scan-paper" ref={paper}/>
      </div>
      {error ? <div role="alert" className="scan-state">
        <FileWarning size={24}/><p>{error}</p>
        <button type="button" className="btn-secondary" onClick={() => retry(a => a + 1)}>Réessayer</button>
      </div> : pending && <div role="status" className="scan-loading">Chargement…</div>}
    </div>
  </section>
}

type Props = {
  entry: Entry
  received: string
  remaining?: number
  busy: boolean
  close: () => void
  children: ReactNode
}

export function ReviewDialog({entry, received, remaining, busy, close, children}: Props) {
  const modal = useRef<HTMLDialogElement>(null)
  const [source, showSource] = useState(false)
  const url = source && entry.original ? entry.original : entry.url
  useEffect(() => {
    const dialog = modal.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return <dialog ref={modal} className="scan-review" aria-label="Vérification du document"
    onCancel={event => {event.preventDefault(); if (!busy) close()}}>
    <div className="scan-head">
      <div className="min-w-0 flex-1">
        <h2 className="truncate font-bold" title={entry.label}>{entry.label}</h2>
        <p className="truncate" title={entry.file + " · " + entry.lot}>{entry.file} · {received}</p>
      </div>
      {remaining && <span className="text-xs font-medium">{remaining} à vérifier</span>}
      <button type="button" autoFocus aria-label="Fermer" disabled={busy} onClick={close}><X size={20}/></button>
    </div>
    <div className="scan-split">
      <Preview key={url} url={url} firstPage={source ? Number(entry.pages?.split(",")[0]) : 1}
        name={source ? "PDF source" : entry.file}/>
      <section className="scan-fields space-y-3" aria-label="Informations du document">
        {entry.original && <button className="scan-source" type="button" aria-pressed={source} onClick={()=>showSource(!source)}>
          {source ? "Revenir au document extrait" : "Voir le PDF source · pages " + entry.pages}
        </button>}
        {children}
      </section>
    </div>
  </dialog>
}
