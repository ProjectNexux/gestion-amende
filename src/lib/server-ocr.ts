import { execFile } from "child_process";
import { promisify } from "util";
import { mkdtemp, readFile, rm, writeFile } from "fs/promises";
import { tmpdir } from "os";
import path from "path";

const execFileAsync = promisify(execFile);

// Local trained data (see public/tessdata/) — avoids tesseract.js falling back to its default
// CDN download on every worker creation, which is slow and fails without outbound network access.
const TESSDATA_PATH = path.join(process.cwd(), "public", "tessdata");
const PDF_OCR_MAX_PAGES = Math.max(1, parseInt(process.env.SCAN_OCR_MAX_PAGES ?? "2", 10));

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

async function ocrPdf(pdfData: Buffer): Promise<string> {
  // Step 1: try native text extraction
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const data = new Uint8Array(pdfData);
  const doc = await pdfjs.getDocument({ data }).promise;

  let nativeText = "";
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    const pageText = content.items
      .map((item: unknown) => {
        const obj = item as Record<string, unknown>;
        return typeof obj.str === "string" ? obj.str : "";
      })
      .join(" ");
    nativeText += (i > 1 ? "\n\n" : "") + pageText;
  }

  // If native text is sufficient (> 80 chars of meaningful content), use it
  const meaningful = nativeText.replace(/\s+/g, "").length;
  if (meaningful > 80) {
    log(`PDF texte natif détecté (${meaningful} chars)`);
    await doc.destroy();
    return nativeText;
  }

  // Image PDFs need rendering before OCR. Prefer Poppler locally; use a consistent
  // PDF.js/node-canvas factory on serverless hosts where Poppler is unavailable.
  const pagesToScan = Math.min(doc.numPages, PDF_OCR_MAX_PAGES);
  log(`PDF image détecté, lancement OCR sur ${pagesToScan}/${doc.numPages} page(s)`);
  let fullText = "";
  let fallbackDoc: typeof doc | undefined;

  const tmpDir = await mkdtemp(path.join(tmpdir(), "scan-ocr-"));
  const { createWorker } = await import("tesseract.js");
  const worker = await createWorker("fra+eng", 1, { langPath: TESSDATA_PATH, gzip: false, cachePath: tmpdir() });
  try {
    const pdfPath = path.join(tmpDir, "input.pdf");
    await writeFile(pdfPath, pdfData);

    for (let i = 1; i <= pagesToScan; i++) {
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
        if (!fallbackDoc) {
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
          fallbackDoc = await pdfjs.getDocument({ data: new Uint8Array(pdfData), CanvasFactory }).promise;
        }
        const page = await fallbackDoc.getPage(i);
        const viewport = page.getViewport({ scale: 2 });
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
      const pageText = await ocrImageBuffer(pngBuffer, worker);
      fullText += (i > 1 ? `\n\n--- PAGE ${i} ---\n\n` : "") + pageText;
    }
  } finally {
    await worker.terminate();
    await fallbackDoc?.destroy();
    await doc.destroy();
    await rm(tmpDir, { recursive: true, force: true });
  }

  return fullText;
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
