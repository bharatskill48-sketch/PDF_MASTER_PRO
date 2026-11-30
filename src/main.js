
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
let file = null;
let pageNumber = 1;
let zoom = 1;
let renderTask = null;
let renderVersion = 0;
let results = [];
let resultIndex = 0;
let query = "";
let rendering = false;

function message(text) {
  $("errorStatus").textContent = text;
}

function status(text) {
  $("pageStatus").textContent = text;
}

function checkElements() {
  const ids = [
    "openBtn", "fileInput", "downloadBtn",
    "searchInput", "searchBtn", "previousMatchBtn",
    "nextMatchBtn", "prevBtn", "nextBtn",
    "pageStatus", "searchStatus", "errorStatus"
  ];

  const missing = ids.filter(id => !$(id));

  if (missing.length) {
    throw new Error("Missing HTML elements: " + missing.join(", "));
  }
}

async function openPDF(selectedFile) {
  if (!selectedFile) return;

  if (!selectedFile.name.toLowerCase().endsWith(".pdf")) {
    throw new Error("Please select a PDF file.");
  }

  status("Opening PDF...");
  message("");

  const bytes = new Uint8Array(
    await selectedFile.arrayBuffer()
  );

  const newPDF = await pdfjsLib.getDocument({
    data: bytes,
    useSystemFonts: true
  }).promise;

  if (renderTask) {
    try { renderTask.cancel(); } catch {}
  }

  if (pdf) await pdf.destroy();

  pdf = newPDF;
  file = selectedFile;
  pageNumber = 1;
  zoom = 1;
  results = [];
  resultIndex = 0;
  query = "";

  $("downloadBtn").disabled = false;
  $("searchInput").value = "";
  $("searchStatus").textContent = "";

  await renderPage();
}

async function renderPage() {
  if (!pdf || rendering) return;

  const version = ++renderVersion;

  if (renderTask) {
    try { renderTask.cancel(); } catch {}
    renderTask = null;
  }

  rendering = true;

  try {
    const page = await pdf.getPage(pageNumber);

    if (version !== renderVersion) return;

    const base = page.getViewport({ scale: 1 });

    const fit = Math.min(
      1,
      (viewer.clientWidth - 24) / base.width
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

    await drawHighlights(scale);

  } catch (error) {
    if (error.name !== "RenderingCancelledException") {
      message("PDF Render Error: " + error.message);
      console.error(error);
    }
  } finally {
    rendering = false;
  }
}

async function drawHighlights(scale) {
  highlights.replaceChildren();

  if (!query || !results.length) return;

  const page = await pdf.getPage(pageNumber);
  const text = await page.getTextContent();
  const viewport = page.getViewport({ scale });

  const needle = query.toLowerCase();

  text.items.forEach(item => {
    if (!item.str) return;

    if (!item.str.toLowerCase().includes(needle)) return;

    const transform = pdfjsLib.Util.transform(
      viewport.transform,
      item.transform
    );

    const el = document.createElement("div");
    el.className = "search-highlight";

    const height = Math.hypot(transform[2], transform[3]);
    const width = Math.max(8, item.width * scale);

    el.style.left = transform[4] + "px";
    el.style.top = (transform[5] - height) + "px";
    el.style.width = width + "px";
    el.style.height = height + "px";

    highlights.appendChild(el);
  });
}

async function goToPage(number) {
  if (!pdf) {
    message("Open a PDF first.");
    return;
  }

  pageNumber = Math.max(
    1,
    Math.min(pdf.numPages, number)
  );

  await renderPage();
}

// OPEN BUTTON

$("openBtn").addEventListener("click", () => {
  $("fileInput").click();
});

$("fileInput").addEventListener("change", async event => {
  try {
    await openPDF(event.target.files[0]);
  } catch (error) {
    message("PDF Error: " + error.message);
    console.error(error);
  }

  event.target.value = "";
});

// PAGE BUTTONS

$("prevBtn").addEventListener("click", () => {
  goToPage(pageNumber - 1);
});

$("nextBtn").addEventListener("click", () => {
  goToPage(pageNumber + 1);
});

// SEARCH

async function searchPDF() {
  if (!pdf) {
    message("Open a PDF first.");
    return;
  }

  query = $("searchInput").value.trim().toLowerCase();

  if (!query) return;

  status("Searching...");
  results = [];
  resultIndex = 0;

  try {
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const content = await page.getTextContent();

      const found = content.items.some(item =>
        item.str?.toLowerCase().includes(query)
      );

      if (found) results.push(i);
    }

    if (!results.length) {
      $("searchStatus").textContent = "No results found.";
      status(`Page ${pageNumber} / ${pdf.numPages}`);
      return;
    }

    await showResult();

  } catch (error) {
    message("Search Error: " + error.message);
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
  if (!file) return;

  const url = URL.createObjectURL(file);
  const link = document.createElement("a");

  link.href = url;
  link.download = file.name;
  link.click();

  setTimeout(() => URL.revokeObjectURL(url), 2000);
});

// SMOOTH PINCH ZOOM

let pointers = new Map();
let startDistance = 0;
let startZoom = 1;
let previewFrame = 0;

function distance(a, b) {
  return Math.hypot(
    a.x - b.x,
    a.y - b.y
  );
}

viewer.addEventListener("pointerdown", event => {
  pointers.set(event.pointerId, {
    x: event.clientX,
    y: event.clientY
  });

  if (pointers.size === 2) {
    const pts = [...pointers.values()];

    startDistance = distance(pts[0], pts[1]);
    startZoom = zoom;

    container.style.transformOrigin = "center center";
    container.style.willChange = "transform";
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
    Math.min(
      5,
      startZoom * distance(pts[0], pts[1]) / startDistance
    )
  );

  if (previewFrame) return;

  previewFrame = requestAnimationFrame(() => {
    previewFrame = 0;

    container.style.transform =
      `scale(${nextZoom / zoom})`;
  });
});

function finishPointer(event) {
  pointers.delete(event.pointerId);

  if (pointers.size < 2 && startDistance) {
    const transform = container.style.transform;
    const match = transform.match(/scale\(([\d.]+)\)/);

    if (match) {
      zoom = Math.max(
        0.5,
        Math.min(5, zoom * Number(match[1]))
      );
    }

    startDistance = 0;
    container.style.transform = "none";
    container.style.willChange = "auto";

    if (pdf) renderPage();
  }
}

viewer.addEventListener("pointerup", finishPointer);
viewer.addEventListener("pointercancel", finishPointer);
viewer.addEventListener("lostpointercapture", finishPointer);

// STARTUP

try {
  checkElements();
  status("Ready - Open a PDF");
  console.log("PDF MASTER PRO ready.");
} catch (error) {
  message(error.message);
  console.error(error);
}
