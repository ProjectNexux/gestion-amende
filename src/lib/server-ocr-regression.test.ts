import test from "node:test";
import assert from "node:assert/strict";
import { createCanvas } from "canvas";
import { PDFDocument } from "pdf-lib";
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
