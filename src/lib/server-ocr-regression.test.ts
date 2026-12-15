import test from "node:test";
import assert from "node:assert/strict";
import { createCanvas } from "canvas";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { serverOcr } from "./server-ocr";

test("image PDF remains readable when Poppler is unavailable on the host", async () => {
  const canvas = createCanvas(1000, 400);
  const context = canvas.getContext("2d");
  context.fillStyle = "white";
  context.fillRect(0, 0, 1000, 400);
  context.fillStyle = "black";
  context.font = "36px sans-serif";
  context.fillText("CONTRAT DE TRAVAIL", 40, 80);
  context.fillText("Courrier de verification du traitement des scans.", 40, 150);
  const document = await PDFDocument.create();
  const image = await document.embedPng(canvas.toBuffer("image/png"));
  document.addPage([1000, 400]).drawImage(image, { x: 0, y: 0, width: 1000, height: 400 });
  const originalPath = process.env.PATH;
  try {
    process.env.PATH = "/nonexistent-poppler";
    const text = await serverOcr(Buffer.from(await document.save()), "application/pdf");
    assert.match(text, /contrat de travail/i);
  } finally {
    if (originalPath === undefined) delete process.env.PATH;
    else process.env.PATH = originalPath;
  }
});


test("hybrid PDF retains native text and reads the scanned third page", async () => {
  const canvas = createCanvas(1400, 500); const context = canvas.getContext("2d");
  context.fillStyle = "white"; context.fillRect(0, 0, 1400, 500); context.fillStyle = "black"; context.font = "48px sans-serif";
  context.fillText("VITESSE RETENUE 93 KM/H", 50, 100); context.fillText("RETRAIT DE 1 POINT", 50, 220);
  const document = await PDFDocument.create(); const font = await document.embedFont(StandardFonts.Helvetica);
  for (let n = 1; n <= 2; n++) {
    const page = document.addPage([1400, 500]);
    page.drawText(`AVIS DE CONTRAVENTION ANTAI PAGE ${n}. Informations du dossier et document original conserve integralement pour consultation.`, { x: 20, y: 400, size: 12, font });
  }
  const image = await document.embedPng(canvas.toBuffer("image/png")); document.addPage([1400, 500]).drawImage(image, { x: 0, y: 0, width: 1400, height: 500 });
  const text = await serverOcr(Buffer.from(await document.save()), "application/pdf");
  assert.match(text, /ANTAI PAGE 1/); assert.match(text, /VITESSE RETENUE 93/i); assert.match(text, /RETRAIT DE 1 POINT/i);
});
