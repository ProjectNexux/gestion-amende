import type { NextConfig } from "next";
import { createRequire } from "node:module";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";

// Worker threads and native libraries are loaded at runtime, outside Next's import graph.
// Include installed dependency trees so deployed OCR matches the local runtime.
function ocrRuntimeFiles() {
  const resolver = createRequire(path.join(process.cwd(), "package.json"));
  const seen = new Set<string>();
  const includes = new Set<string>(["./public/tessdata/*.traineddata"]);
  function visit(name: string, parent = process.cwd()) {
    let entry: string;
    try { entry = resolver.resolve(`${name}/package.json`, { paths: [parent] }); }
    catch { try { entry = resolver.resolve(name, { paths: [parent] }); } catch { return; } }
    let directory = path.dirname(entry);
    while (!existsSync(path.join(directory, "package.json")) && directory !== path.dirname(directory)) directory = path.dirname(directory);
    if (seen.has(directory)) return;
    seen.add(directory);
    const marker = directory.indexOf(`${path.sep}node_modules${path.sep}`);
    if (marker < 0) return;
    includes.add(`./${directory.slice(marker + 1).split(path.sep).join("/")}/**/*`);
    const manifest = JSON.parse(readFileSync(path.join(directory, "package.json"), "utf8"));
    for (const dependency of Object.keys({ ...manifest.dependencies, ...manifest.optionalDependencies })) visit(dependency, directory);
  }
  for (const name of ["tesseract.js", "canvas", "sharp", "pdfjs-dist"]) visit(name);
  return [...includes];
}
const ocrFiles = ocrRuntimeFiles();

const nextConfig: NextConfig = {
  distDir: process.env.ADMINOPTIMOVE_DIST_DIR || ".next",
  experimental: {
    serverActions: { bodySizeLimit: "10mb" },
  },
  serverExternalPackages: ["exceljs", "canvas", "sharp", "tesseract.js", "imapflow", "mailparser", "pdfjs-dist", "nodemailer"],
  // pdfjs-dist dynamically loads its own worker file (pdf.worker.mjs) at runtime — Vercel's
  // file-tracing can't discover that via static analysis, so without this the worker file is
  // silently dropped from the deployed function and every PDF OCR/text-extraction call fails
  // with "Setting up fake worker failed: Cannot find module '.../pdf.worker.mjs'" in production
  // (while working fine locally, where the full node_modules tree is always present).
  outputFileTracingIncludes: Object.fromEntries([
    "/api/documents/import", "/api/scan-email/process", "/api/scan-email/poll",
    "/api/scan-email/manual-classify", "/api/documents/[id]/confirm", "/api/contraventions/[id]/analyze",
  ].map(route => [route, ocrFiles])),

  // Factures/Impôts moved out of "Courriers" into their own "Comptabilité" section.
  async redirects() {
    return [
      { source: "/courriers/factures", destination: "/comptabilite/factures", permanent: true },
      { source: "/courriers/impots-comptabilite", destination: "/comptabilite/impots", permanent: true },
    ];
  },
};

export default nextConfig;
