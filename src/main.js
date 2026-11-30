
import * as pdfjsLib from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import "./style.css";

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

const $ = id => document.getElementById(id);

const canvas = $("pdfCanvas");
const ctx = canvas.getContext("2d");
const viewer = $("viewer");
const container = $("pageContainer");
const layer = $("highlightLayer");

let pdf = null;
let currentFile = null;
let pageNumber = 1;
let zoom = 1;
let renderTask = null;
let renderVersion = 0;
let query = "";
let matches = [];
let matchIndex = 0;
let renderQueue = Promise.resolve();

function status(message) {
  $("pageStatus").textContent = message;
}

function showError(error) {
  console.error(error);
  $("errorStatus").textContent =
    "Error: " + (error?.message || String(error));
}

function clearError() {
  $("errorStatus").textContent = "";
}

// OPEN PDF BUTTON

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

    const oldPDF = pdf;

    if (renderTask) {
      try { renderTask.cancel(); } catch {}
    }

    pdf = newPDF;
    currentFile = file;
    pageNumber = 1;
    zoom = 1;
    query = "";
    matches = [];
    matchIndex = 0;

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
    showError(error);
    status("PDF Open Failed");
  }

  event.target.value = "";
});

// PDF RENDER

function renderPage() {
  const version = ++renderVersion;

  if (!pdf) return Promise.resolve();

  if (renderTask) {
    try { renderTask.cancel(); } catch {}
  }

  const job = async () => {
    if (version !== renderVersion || !pdf) return;

    const activePDF = pdf;
    const activePage = pageNumber;

    try {
      const page = await activePDF.getPage(activePage);

      if (version !== renderVersion) return;

      const original = page.getViewport({ scale: 1 });

      const fitScale = Math.min(
        1,
        (viewer.clientWidth - 24) / original.width
      );

      const scale = Math.max(0.1, fitScale) * zoom;
      const viewport = page.getViewport({ scale });

      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      canvas.width = Math.ceil(viewport.width * dpr);
      canvas.height = Math.ceil(viewport.height * dpr);

      canvas.style.width = viewport.width + "px";
      canvas.style.height = viewport.height + "px";

      container.style.width = viewport.width + "px";
      container.style.height = viewport.height + "px";

      layer.style.width = viewport.width + "px";
      layer.style.height = viewport.height + "px";

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const task = page.render({
        canvasContext: ctx,
        viewport
      });

      renderTask = task;
      await task.promise;

      if (version !== renderVersion) return;

      renderTask = null;

      status(`Page ${pageNumber} / ${activePDF.numPages}`);

      await drawHighlights(page, viewport, scale);

    } catch (error) {
      if (error.name !== "RenderingCancelledException") {
        showError(error);
      }
    }
  };

  renderQueue = renderQueue.then(job, job);
  return renderQueue;
}

// SEARCH HIGHLIGHT

async function drawHighlights(page, viewport, scale) {
  layer.replaceChildren();

  if (!query || !matches.length) return;

  const text = await page.getTextContent();

  for (const item of text.items) {
    if (!item.str?.toLowerCase().includes(query)) continue;

    const transform = pdfjsLib.Util.transform(
      viewport.transform,
      item.transform
    );

    const height = Math.hypot(transform[2], transform[3]);

    const mark = document.createElement("div");
    mark.className = "search-highlight";
    mark.style.left = transform[4] + "px";
    mark.style.top = (transform[5] - height) + "px";
    mark.style.width = Math.max(8, item.width * scale) + "px";
    mark.style.height = height + "px";

    layer.appendChild(mark);
  }
}

// PAGE NAVIGATION

async function goToPage(number) {
  if (!pdf) {
    status("Please open a PDF first.");
    return;
  }

  pageNumber = Math.max(1, Math.min(pdf.numPages, number));
  await renderPage();
}

$("nextBtn").addEventListener("click", () => {
  goToPage(pageNumber + 1);
});

$("prevBtn").addEventListener("click", () => {
  goToPage(pageNumber - 1);
});

// PDF SEARCH

async function searchPDF() {
  if (!pdf) {
    status("Please open a PDF first.");
    return;
  }

  query = $("searchInput").value.trim().toLowerCase();
  if (!query) return;

  $("searchBtn").disabled = true;
  $("searchStatus").textContent = "Searching...";
  matches = [];
  matchIndex = 0;

  try {
    const activePDF = pdf;

    for (let i = 1; i <= activePDF.numPages; i++) {
      if (activePDF !== pdf) return;

      const page = await activePDF.getPage(i);
      const text = await page.getTextContent();

      if (text.items.some(item =>
        item.str?.toLowerCase().includes(query)
      )) {
        matches.push(i);
      }
    }

    if (!matches.length) {
      $("searchStatus").textContent = "No results found.";
      layer.replaceChildren();
      return;
    }

    await showMatch();

  } catch (error) {
    showError(error);
  } finally {
    $("searchBtn").disabled = false;
  }
}

async function showMatch() {
  pageNumber = matches[matchIndex];
  await renderPage();

  $("searchStatus").textContent =
    `Match ${matchIndex + 1} of ${matches.length} | Page ${pageNumber}`;
}

$("searchBtn").addEventListener("click", searchPDF);

$("searchInput").addEventListener("keydown", event => {
  if (event.key === "Enter") searchPDF();
});

$("nextMatchBtn").addEventListener("click", async () => {
  if (!matches.length) return;

  matchIndex = (matchIndex + 1) % matches.length;
  await showMatch();
});

$("previousMatchBtn").addEventListener("click", async () => {
  if (!matches.length) return;

  matchIndex =
    (matchIndex - 1 + matches.length) % matches.length;

  await showMatch();
});

// DOWNLOAD ORIGINAL PDF

$("downloadBtn").addEventListener("click", () => {
  if (!currentFile) return;

  const url = URL.createObjectURL(currentFile);
  const link = document.createElement("a");

  link.href = url;
  link.download = currentFile.name;
  link.click();

  setTimeout(() => URL.revokeObjectURL(url), 3000);
});

// TWO-FINGER PINCH ZOOM

let startDistance = 0;
let startZoom = 1;
let temporaryZoom = 1;

function touchDistance(touches) {
  return Math.hypot(
    touches[0].clientX - touches[1].clientX,
    touches[0].clientY - touches[1].clientY
  );
}

viewer.addEventListener("touchstart", event => {
  if (event.touches.length === 2) {
    startDistance = touchDistance(event.touches);
    startZoom = zoom;
    temporaryZoom = zoom;
  }
}, { passive: true });

viewer.addEventListener("touchmove", event => {
  if (event.touches.length !== 2 || !startDistance) return;

  event.preventDefault();

  temporaryZoom = Math.max(
    0.5,
    Math.min(5,
      startZoom * touchDistance(event.touches) / startDistance
    )
  );

  container.style.transformOrigin = "top center";
  container.style.transform = `scale(${temporaryZoom / zoom})`;
}, { passive: false });

viewer.addEventListener("touchend", event => {
  if (event.touches.length < 2 && startDistance) {
    zoom = temporaryZoom;
    startDistance = 0;
    container.style.transform = "none";
    renderPage();
  }
}, { passive: true });

viewer.addEventListener("touchcancel", () => {
  startDistance = 0;
  container.style.transform = "none";
  renderPage();
}, { passive: true });

// CAD FILE SELECTION

$("openCADBtn").addEventListener("click", () => {
  $("cadFileInput").click();
});

$("cadFileInput").addEventListener("change", event => {
  const file = event.target.files?.[0];
  if (!file) return;

  const ext = file.name.split(".").pop().toLowerCase();

  $("cadViewerSection").hidden = false;
  viewer.hidden = true;

  if (ext === "dwg" || ext === "dxf") {
    $("cadStatus").textContent =
      `${file.name} selected. CAD rendering engine is not connected yet.`;
  } else {
    $("cadStatus").textContent = "Unsupported file format.";
  }

  event.target.value = "";
});

// STARTUP

status("PDF MASTER PRO Ready");
console.log("PDF MASTER PRO started successfully.");
