import { execFile } from "child_process";
import { promisify } from "util";
import { mkdtemp, readFile, rm, writeFile } from "fs/promises";
import { tmpdir } from "os";
import path from "path";

const execFileAsync = promisify(execFile);

// Local trained data (see public/tessdata/) — avoids tesseract.js falling back to its default
// CDN download on every worker creation, which is slow and fails without outbound network access.
const TESSDATA_PATH = path.join(process.cwd(), "public", "tessdata");
// Process every page: later pages may contain payment details or offence information.

function log(msg: string) { console.log(`[EMAIL-SCAN][OCR] ${msg}`); }

/**
 * Server-side OCR using tesseract.js (WASM, no system install needed).
 * Handles PDF (native text or image-based) and image files.
 */
export async function serverOcr(fileData: Buffer, mime: string): Promise<string> {
  if (mime === "application/pdf") {
    return ocrPdf(fileData);
  }
  // JPG/PNG: direct OCR
  return ocrImageBuffer(fileData);
}

export async function openRasterPdf(pdfData: Buffer) {
  const { createCanvas } = await import("canvas");
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  // PDF.js defaults to a different canvas implementation internally. Mixing
  // implementations breaks embedded images ("Image or Canvas expected").
  class CanvasFactory {
    create(width: number, height: number) {
      const canvas = createCanvas(width, height);
      return { canvas, context: canvas.getContext("2d") };
    }
    reset(target: ReturnType<CanvasFactory["create"]>, width: number, height: number) {
      target.canvas.width = width;
      target.canvas.height = height;
    }
    destroy(target: ReturnType<CanvasFactory["create"]>) {
      target.canvas.width = 0;
      target.canvas.height = 0;
    }
  }
  return pdfjs.getDocument({ data: new Uint8Array(pdfData), CanvasFactory, isEvalSupported: false }).promise;
}

async function ocrPdf(pdfData: Buffer): Promise<string> {
  // Step 1: try native text extraction
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const data = new Uint8Array(pdfData);
  const doc = await pdfjs.getDocument({ data }).promise;

  const pageTexts: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    const pageText = content.items
      .map((item: unknown) => {
        const obj = item as Record<string, unknown>;
        return typeof obj.str === "string" ? obj.str + (obj.hasEOL ? "\n" : " ") : "";
      })
      .join("");
    pageTexts.push(pageText);
  }

  // Hybrid PDFs can mix digital text and scanned images; assess each page separately.
  const pagesNeedingOcr = pageTexts.map((text, index) => ({ index, meaningful: text.replace(/\s+/g, "").length }))
    .filter((page) => page.meaningful < 80).map((page) => page.index + 1);
  if (!pagesNeedingOcr.length) {
    await doc.destroy();
    return pageTexts.map((t,i)=>pageTexts.length===1?t:"--- PAGE "+(i+1)+" ---\n"+t).join("\n\n");
  }
  const pagesToScan = doc.numPages;
  log(`PDF : lecture OCR de ${pagesNeedingOcr.length} page(s) image sur ${doc.numPages}`);
  let fallbackDoc: typeof doc | undefined;

  const tmpDir = await mkdtemp(path.join(tmpdir(), "scan-ocr-"));
  const { createWorker } = await import("tesseract.js");
  const worker = await createWorker("fra+eng", 1, { langPath: TESSDATA_PATH, gzip: false, cachePath: tmpdir() });
  try {
    const pdfPath = path.join(tmpDir, "input.pdf");
    await writeFile(pdfPath, pdfData);

    for (let i = 1; i <= pagesToScan; i++) {
      if (!pagesNeedingOcr.includes(i)) continue;
      const outPrefix = path.join(tmpDir, `page-${i}`);
      let pngBuffer: Buffer;
      try {
        await execFileAsync("pdftoppm", [
          "-png", "-singlefile", "-r", "300", "-f", String(i), "-l", String(i), pdfPath, outPrefix,
        ]);
        pngBuffer = await readFile(`${outPrefix}.png`);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        // Serverless hosts do not ship Poppler. Render with the bundled canvas library.
        const { createCanvas } = await import("canvas");
        fallbackDoc ??= await openRasterPdf(pdfData);
        const page = await fallbackDoc.getPage(i);
        const baseViewport = page.getViewport({ scale: 1 });
        const scale = Math.min(300 / 72, 5000 / Math.max(baseViewport.width, baseViewport.height));
        const viewport = page.getViewport({ scale });
        const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
        try {
          await page.render({ canvasContext: canvas.getContext("2d") as unknown as CanvasRenderingContext2D, viewport }).promise;
          pngBuffer = canvas.toBuffer("image/png");
        } finally {
          canvas.width = 0;
          canvas.height = 0;
          page.cleanup();
        }
      }
      let pageText = await ocrImageBuffer(pngBuffer, worker);
      if (/avis\s+de\s+contravention/i.test(pageText) && /antai|r[ée]publique\s+fran[çc]aise/i.test(pageText)) {
        // ANTAI layouts have columns and shaded boxes: read these independently at scan resolution.
        const { default: sharp } = await import("sharp");
        const size = await sharp(pngBuffer).metadata();
        if (size.width && size.height) {
          const regions = [
            [0.055, 0.045, 0.285, 0.085], // notice number, excluding the neighbouring republic heading
            [0.70, 0.040, 0.27, 0.085], // printed notice date
            [0.055, 0.340, 0.53, 0.145], // offence, observation date/time and location
            [0.585, 0.330, 0.36, 0.065], // vehicle identification
            [0.055, 0.795, 0.54, 0.19], // amounts and the explicitly printed payment periods
          ];
          const regional: string[] = [];
          await worker.setParameters({ tessedit_pageseg_mode: "6" as import("tesseract.js").PSM });
          try {
            for (const [x, y, width, height] of regions) {
              const crop = await sharp(pngBuffer).extract({ left: Math.floor(x * size.width), top: Math.floor(y * size.height), width: Math.floor(width * size.width), height: Math.floor(height * size.height) }).png().toBuffer();
              regional.push(await ocrImageBuffer(crop, worker));
            }
          } finally { await worker.setParameters({ tessedit_pageseg_mode: "3" as import("tesseract.js").PSM }); }
          pageText = regional.join("\n\n") + "\n\n" + pageText;
        }
      }
      pageTexts[i - 1] = pageText;
    }
  } finally {
    await worker.terminate();
    await fallbackDoc?.destroy();
    await doc.destroy();
    await rm(tmpDir, { recursive: true, force: true });
  }

  return pageTexts.map((text, index) => `--- PAGE ${index + 1} ---\n${text}`).join("\n\n");
}

async function ocrImageBuffer(imgBuffer: Buffer, sharedWorker?: Awaited<ReturnType<typeof import("tesseract.js")["createWorker"]>>): Promise<string> {
  // Preprocess with sharp for better OCR results — loaded lazily: most documents are native-text
  // PDFs that never reach this function, so this avoids paying sharp's native-addon memory cost
  // on every cold start.
  const { default: sharp } = await import("sharp");
  const processed = await sharp(imgBuffer)
    .greyscale()
    .normalise()
    .sharpen()
    .png()
    .toBuffer();

  const worker =
    sharedWorker ??
    (await (await import("tesseract.js")).createWorker("fra+eng", 1, { langPath: TESSDATA_PATH, gzip: false, cachePath: tmpdir() }));

  try {
    const { data } = await worker.recognize(processed);
    return data.text;
  } finally {
    if (!sharedWorker) await worker.terminate();
  }
}
