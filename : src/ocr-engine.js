
import { createWorker } from "tesseract.js";

let worker = null;

export async function initializeOCR(language = "eng") {
  if (!worker) {
    worker = await createWorker(language);
  }

  return true;
}

export async function recognizePDFPage(pdfDoc, pageNumber) {
  if (!pdfDoc) {
    throw new Error("Please open a PDF first.");
  }

  if (!worker) {
    await initializeOCR("eng");
  }

  const page = await pdfDoc.getPage(pageNumber);

  const viewport = page.getViewport({
    scale: 2
  });

  const canvas = document.createElement("canvas");

  canvas.width = viewport.width;
  canvas.height = viewport.height;

  const context = canvas.getContext("2d");

  await page.render({
    canvasContext: context,
    viewport
  }).promise;

  const result = await worker.recognize(canvas);

  return {
    text: result.data.text,
    confidence: result.data.confidence
  };
}

export async function closeOCR() {
  if (worker) {
    await worker.terminate();
    worker = null;
  }
}
