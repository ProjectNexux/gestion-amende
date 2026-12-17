import { aiConfigured, analyse, type Insight } from "./analyse";
import { openRasterPdf } from "../server-ocr";

type InputPage = { page: number; text: string; image?: string };

// Bound both the vision input and memory per request. Never change the stored original.
async function imageUrl(bytes: Buffer) {
  const { default: sharp } = await import("sharp");
  for (const size of [1440, 1000, 720]) {
    const jpeg = await sharp(bytes).rotate().flatten({ background: "white" })
      .resize(size, size, { fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: size === 720 ? 65 : 84 }).toBuffer();
    if (jpeg.length <= 320_000) return "data:image/jpeg;base64," + jpeg.toString("base64");
  }
  throw Error("Image trop volumineuse pour l’analyse");
}

async function* scanPages(bytes: Buffer, mime: string): AsyncGenerator<InputPage> {
  if (mime !== "application/pdf") {
    yield { page: 1, text: "", image: await imageUrl(bytes) };
    return;
  }
  const doc = await openRasterPdf(bytes);
  try {
    if (doc.numPages > 500) throw Error("PDF de plus de 500 pages");
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      try {
        const content = await page.getTextContent();
        const text = content.items.map(i => "str" in i ? i.str : "").join(" ").trim();
        if (text.replace(/\s/g, "").length >= 80 && text.length <= 24000) {
          yield { page: n, text };
          continue;
        }
        // Scanned, blank and handwritten pages need a visual reading even if local OCR failed.
        const { createCanvas } = await import("canvas");
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: 1440 / Math.max(base.width, base.height) });
        const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
        try {
          await page.render({ canvasContext: canvas.getContext("2d") as unknown as CanvasRenderingContext2D, viewport }).promise;
          yield { page: n, text: "", image: await imageUrl(canvas.toBuffer("image/png")) };
        } finally { canvas.width = canvas.height = 0; }
      } finally { page.cleanup(); }
    }
  } finally { await doc.destroy(); }
}

// A split proposal is signed for the original file and its owner, just like a browser preview.
export async function mailAdvice(org: string, bytes: Buffer, mime: string, file?: string) {
  if (!org || !aiConfigured()) throw Error("Analyse indisponible");
  const deadline = Date.now() + 90_000;
  const hints: Insight[] = [];
  let pages: InputPage[] = [];
  async function submit() {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw Error("Délai dépassé");
    const result = await analyse(org, { json: async () => ({ confirmed: true, pages, file }) }, remaining);
    if (!result.ok) throw Error("Analyse indisponible");
    const batch: Insight[] = (await result.json()).pages;
    hints.push(...batch.slice(hints.length ? 1 : 0));
    // Keep the last page for context across batches, without counting it twice.
    pages = [pages[pages.length - 1]];
  }
  for await (const page of scanPages(bytes, mime)) {
    pages.push(page);
    if (pages.length === 8) await submit();
  }
  if (pages.length > (hints.length ? 1 : 0)) await submit();
  if (!hints.length) throw Error("Aucune page analysée");
  return hints;
}
