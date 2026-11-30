oo
import * as pdfjsLib from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import "./style.css";

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

const $ = id => document.getElementById(id);

const canvas = $("pdfCanvas");
const ctx = canvas.getContext("2d", { alpha: false });
const viewer = $("viewer");
const container = $("pageContainer");
const highlights = $("highlightLayer");

let pdf = null;
let selectedFile = null;
let pageNumber = 1;
let zoom = 1;
let renderTask = null;
let renderVersion = 0;
let results = [];
let resultIndex = 0;
let query = "";
let renderQueue = Promise.resolve();

function status(message) {
  $("pageStatus").textContent = message;
}

function errorMessage(error) {
  console.error(error);
  $("errorStatus").textContent =
    "Error: " + (error.message || String(error));
}

function clearError() {
  $("errorStatus").textContent = "";
}

// OPEN PDF

$("openBtn").addEventListener("click", () => {
  $("fileInput").click();
});

$("fileInput").addEventListener("change", async event => {
  const file = event.target.files?.[0];
  if (!file) return;

  try {
    clearError();
    status("Opening PDF...");

    const bytes = new Uint8Array(await file.arrayBuffer());

    const newPDF = await pdfjsLib.getDocument({
      data: bytes,
      useSystemFonts: true
    }).promise;

    if (renderTask) {
      try { renderTask.cancel(); } catch {}
    }

    const oldPDF = pdf;
    pdf = newPDF;
    selectedFile = file;
    pageNumber = 1;
    zoom = 1;
    results = [];
    resultIndex = 0;
    query = "";

    $("searchInput").value = "";
    $("searchStatus").textContent = "";
    $("downloadBtn").disabled = false;

    viewer.hidden = false;
    $("cadViewerSection").hidden = true;

    if (oldPDF) {
      try { await oldPDF.destroy(); } catch {}
    }

    await renderPage();

  } catch (error) {
    errorMessage(error);
    status("PDF could not open.");
  }

  event.target.value = "";
});

// RENDER PDF - SERIAL QUEUE

function renderPage() {
  const version = ++renderVersion;

  if (!pdf) return Promise.resolve();

  if (renderTask) {
    try {
      renderTask.cancel();
    } catch {}
  }

  const job = async () => {
    if (version !== renderVersion || !pdf) return;

    const currentPDF = pdf;
    const currentPage = pageNumber;

    try {
      const page = await currentPDF.getPage(currentPage);

      if (version !== renderVersion) return;

      const base = page.getViewport({ scale: 1 });

      const fit = Math.min(
        1,
        Math.max(0.1, (viewer.clientWidth - 24) / base.width)
      );

      const scale = fit * zoom;
      const viewport = page.getViewport({ scale });

      const dpr = Math.min(
        window.devicePixelRatio || 1,
        2
      );

      canvas.width = Math.ceil(viewport.width * dpr);
      canvas.height = Math.ceil(viewport.height * dpr);

      canvas.style.width = viewport.width + "px";
      canvas.style.height = viewport.height + "px";

      container.style.width = viewport.width + "px";
      container.style.height = viewport.height + "px";

      highlights.style.width = viewport.width + "px";
      highlights.style.height = viewport.height + "px";

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const task = page.render({
        canvasContext: ctx,
        viewport
      });

      renderTask = task;

      await task.promise;

      if (version !== renderVersion) return;

      renderTask = null;

      status(`Page ${pageNumber} / ${pdf.numPages}`);

      await drawHighlights(page, viewport, scale);

    } catch (error) {
      if (error.name !== "RenderingCancelledException") {
        errorMessage(error);
      }
    }
  };

  renderQueue = renderQueue.then(job, job);

  return renderQueue;
}

// SEARCH HIGHLIGHTS

async function drawHighlights(page, viewport, scale) {
  highlights.replaceChildren();

  if (!query || !results.length) return;

  const text = await page.getTextContent();

  for (const item of text.items) {
    if (!item.str?.toLowerCase().includes(query)) continue;

    const transform = pdfjsLib.Util.transform(
      viewport.transform,
      item.transform
    );

    const height = Math.hypot(transform[2], transform[3]);

    const element = document.createElement("div");
    element.className = "search-highlight";

    element.style.left = transform[4] + "px";
    element.style.top = (transform[5] - height) + "px";
    element.style.width = Math.max(8, item.width * scale) + "px";
    element.style.height = height + "px";

    highlights.appendChild(element);
  }
}

// PAGE NAVIGATION

async function goToPage(number) {
  if (!pdf) {
    status("Please open a PDF first.");
    return;
  }

  pageNumber = Math.max(
    1,
    Math.min(pdf.numPages, number)
  );

  await renderPage();
}

$("nextBtn").addEventListener("click", () => {
  goToPage(pageNumber + 1);
});

$("prevBtn").addEventListener("click", () => {
  goToPage(pageNumber - 1);
});

// SEARCH

async function searchPDF() {
  if (!pdf) {
    status("Open a PDF first.");
    return;
  }

  query = $("searchInput").value.trim().toLowerCase();

  if (!query) return;

  $("searchBtn").disabled = true;
  $("searchStatus").textContent = "Searching...";

  results = [];
  resultIndex = 0;

  try {
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const text = await page.getTextContent();

      if (text.items.some(item =>
        item.str?.toLowerCase().includes(query)
      )) {
        results.push(i);
      }
    }

    if (!results.length) {
      $("searchStatus").textContent = "No results found.";
      highlights.replaceChildren();
      return;
    }

    await showResult();

  } catch (error) {
    errorMessage(error);
  } finally {
    $("searchBtn").disabled = false;
  }
}

async function showResult() {
  pageNumber = results[resultIndex];

  await renderPage();

  $("searchStatus").textContent =
    `Match ${resultIndex + 1} of ${results.length} | Page ${pageNumber}`;
}

$("searchBtn").addEventListener("click", searchPDF);

$("searchInput").addEventListener("keydown", event => {
  if (event.key === "Enter") searchPDF();
});

$("nextMatchBtn").addEventListener("click", async () => {
  if (!results.length) return;

  resultIndex = (resultIndex + 1) % results.length;
  await showResult();
});

$("previousMatchBtn").addEventListener("click", async () => {
  if (!results.length) return;

  resultIndex =
    (resultIndex - 1 + results.length) % results.length;

  await showResult();
});

// DOWNLOAD

$("downloadBtn").addEventListener("click", () => {
  if (!selectedFile) return;

  const url = URL.createObjectURL(selectedFile);
  const link = document.createElement("a");

  link.href = url;
  link.download = selectedFile.name;
  link.click();

  setTimeout(() => URL.revokeObjectURL(url), 3000);
});

// TWO FINGER PINCH ZOOM

let pointers = new Map();
let startDistance = 0;
let startZoom = 1;

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

viewer.addEventListener("pointerdown", event => {
  if (event.pointerType !== "touch") return;

  pointers.set(event.pointerId, {
    x: event.clientX,
    y: event.clientY
  });

  if (pointers.size === 2) {
    const pts = [...pointers.values()];
    startDistance = distance(pts[0], pts[1]);
    startZoom = zoom;
  }
});

viewer.addEventListener("pointermove", event => {
  if (!pointers.has(event.pointerId)) return;

  pointers.set(event.pointerId, {
    x: event.clientX,
    y: event.clientY
  });

  if (pointers.size !== 2 || !startDistance) return;

  event.preventDefault();

  const pts = [...pointers.values()];

  const nextZoom = Math.max(
    0.5,
    Math.min(5,
      startZoom * distance(pts[0], pts[1]) / startDistance
    )
  );

  container.style.transformOrigin = "top center";
  container.style.transform = `scale(${nextZoom / zoom})`;
  container.dataset.nextZoom = String(nextZoom);
});

function finishPinch(event) {
  if (!pointers.has(event.pointerId)) return;

  pointers.delete(event.pointerId);

  if (pointers.size < 2 && startDistance) {
    const nextZoom = Number(container.dataset.nextZoom);

    if (nextZoom) zoom = nextZoom;

    container.style.transform = "none";
    startDistance = 0;

    renderPage();
  }
}

viewer.addEventListener("pointerup", finishPinch);
viewer.addEventListener("pointercancel", finishPinch);

// CAD FILE PICKER

$("openCADBtn").addEventListener("click", () => {
  $("cadFileInput").click();
});

$("cadFileInput").addEventListener("change", event => {
  const file = event.target.files?.[0];
  if (!file) return;

  const extension = file.name.split(".").pop().toLowerCase();

  if (extension === "dxf") {
    $("cadStatus").textContent =
      "DXF selected. A DXF parser and drawing engine must be installed.";
  } else if (extension === "dwg") {
    $("cadStatus").textContent =
      "DWG selected. A compatible DWG conversion engine is required.";
  } else {
    $("cadStatus").textContent = "Unsupported CAD file.";
  }

  $("cadViewerSection").hidden = false;
  viewer.hidden = true;

  event.target.value = "";
});

// START

console.log("PDF MASTER PRO ready.");
console.log("PDF MASTER PRO started.");
