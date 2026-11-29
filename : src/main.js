
import * as pdfjsLib from "pdfjs-dist";
import worker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import "./style.css";

pdfjsLib.GlobalWorkerOptions.workerSrc = worker;

const fileInput = document.getElementById("fileInput");
const openBtn = document.getElementById("openBtn");
const canvas = document.getElementById("pdfCanvas");
const ctx = canvas.getContext("2d");

let pdfDoc = null;
let currentPage = 1;
let zoom = 1;
let renderTask = null;

openBtn.onclick = () => fileInput.click();

fileInput.onchange = async (event) => {
  const file = event.target.files[0];

  if (!file) return;

  if (file.type !== "application/pdf") {
    alert("Please select a PDF file");
    return;
  }

  try {
    const data = new Uint8Array(await file.arrayBuffer());

    pdfDoc = await pdfjsLib.getDocument({
      data,
      useSystemFonts: true
    }).promise;

    currentPage = 1;
    zoom = 1;

    renderPage();

  } catch (error) {
    console.error(error);
    alert("PDF could not be opened");
  }
};

async function renderPage() {
  if (!pdfDoc) return;

  if (renderTask) {
    renderTask.cancel();
    renderTask = null;
  }

  const page = await pdfDoc.getPage(currentPage);

  const viewport = page.getViewport({
    scale: zoom
  });

  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  canvas.width = viewport.width * dpr;
  canvas.height = viewport.height * dpr;

  canvas.style.width = viewport.width + "px";
  canvas.style.height = viewport.height + "px";

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  renderTask = page.render({
    canvasContext: ctx,
    viewport: viewport
  });

  try {
    await renderTask.promise;
  } catch (error) {
    if (error.name !== "RenderingCancelledException") {
      console.error(error);
    }
  }

  document.getElementById("pageStatus").textContent =
    `Page ${currentPage} / ${pdfDoc.numPages}`;
}

document.getElementById("zoomInBtn").onclick = () => {
  zoom = Math.min(zoom * 1.2, 4);
  renderPage();
};

document.getElementById("zoomOutBtn").onclick = () => {
  zoom = Math.max(zoom / 1.2, 0.35);
  renderPage();
};

document.getElementById("nextBtn").onclick = () => {
  if (pdfDoc && currentPage < pdfDoc.numPages) {
    currentPage++;
    renderPage();
  }
};

document.getElementById("prevBtn").onclick = () => {
  if (pdfDoc && currentPage > 1) {
    currentPage--;
    renderPage();
  }
};
