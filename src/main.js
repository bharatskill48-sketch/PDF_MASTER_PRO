
import "./style.css";

const $ = id => document.getElementById(id);

let pdfjs = null;
let pdfDoc = null;
let cadViewer = null;
let pdfFile = null;
let page = 1;
let zoom = 1;
let query = "";
let matches = [];
let matchIndex = 0;
let renderTask = null;
let renderVersion = 0;
let busy = false;

const canvas = $("pdfCanvas");
const ctx = canvas.getContext("2d");
const viewer = $("pdfViewer");

function showError(error) {
  console.error(error);
  $("errorStatus").textContent =
    error?.message || String(error);
}

function setStatus(text) {
  $("pageStatus").textContent = text;
}

// Attach buttons BEFORE loading libraries.

$("openBtn").addEventListener("click", () => {
  $("fileInput").click();
});

$("openCADBtn").addEventListener("click", () => {
  $("cadFileInput").click();
});

$("fileInput").addEventListener("change", async e => {
  const file = e.target.files[0];
  if (!file) return;

  try {
    await openPDF(file);
  } catch (err) {
    showError(err);
  }

  e.target.value = "";
});

$("cadFileInput").addEventListener("change", async e => {
  const file = e.target.files[0];
  if (!file) return;

  try {
    await openCAD(file);
  } catch (err) {
    showError(err);
    $("cadStatus").textContent = "CAD Error: " + err.message;
  }

  e.target.value = "";
});

$("prevBtn").addEventListener("click", () => {
  goToPage(page - 1).catch(showError);
});

$("nextBtn").addEventListener("click", () => {
  goToPage(page + 1).catch(showError);
});

$("downloadBtn").addEventListener("click", () => {
  if (!pdfFile) return;

  const url = URL.createObjectURL(pdfFile);
  const a = document.createElement("a");

  a.href = url;
  a.download = pdfFile.name;
  a.click();

  setTimeout(() => URL.revokeObjectURL(url), 3000);
});

$("searchBtn").addEventListener("click", () => {
  searchPDF().catch(showError);
});

$("searchInput").addEventListener("keydown", e => {
  if (e.key === "Enter") searchPDF().catch(showError);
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

$("fitCADBtn").addEventListener("click", () => {
  try {
    cadViewer?.fitToView();
  } catch (err) {
    showError(err);
  }
});

// Load libraries separately.

async function loadPDFLibrary() {
  if (!pdfjs) {
    pdfjs = await import("pdfjs-dist");

    const worker = await import(
      "pdfjs-dist/build/pdf.worker.min.mjs?url"
    );

    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  }

  return pdfjs;
}

async function openPDF(file) {
  if (!file.name.toLowerCase().endsWith(".pdf")) {
    throw new Error("Select a PDF file.");
  }

  setStatus("Loading PDF...");
  await loadPDFLibrary();

  const data = new Uint8Array(await file.arrayBuffer());

  const newDoc = await pdfjs.getDocument({
    data,
    useSystemFonts: true
  }).promise;

  if (pdfDoc) await pdfDoc.destroy();

  pdfDoc = newDoc;
  pdfFile = file;
  page = 1;
  zoom = 1;
  query = "";
  matches = [];

  $("downloadBtn").disabled = false;
  $("fitCADBtn").disabled = true;

  viewer.hidden = false;
  $("cadViewerSection").hidden = true;
  $("searchStatus").textContent = "";

  await renderPage();
}

async function renderPage() {
  if (!pdfDoc) return;

  const version = ++renderVersion;

  if (renderTask) {
    try {
      renderTask.cancel();
    } catch {}
  }

  const currentDoc = pdfDoc;
  const currentPage = page;

  const pdfPage = await currentDoc.getPage(currentPage);

  if (version !== renderVersion) return;

  const base = pdfPage.getViewport({ scale: 1 });

  const fit = Math.min(
    1,
    (viewer.clientWidth - 24) / base.width
  );

  const scale = fit * zoom;
  const viewport = pdfPage.getViewport({ scale });

  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  canvas.width = Math.round(viewport.width * dpr);
  canvas.height = Math.round(viewport.height * dpr);

  canvas.style.width = viewport.width + "px";
  canvas.style.height = viewport.height + "px";

  $("pageContainer").style.width = viewport.width + "px";
  $("pageContainer").style.height = viewport.height + "px";

  $("highlightLayer").style.width = viewport.width + "px";
  $("highlightLayer").style.height = viewport.height + "px";

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const task = pdfPage.render({
    canvasContext: ctx,
    viewport
  });

  renderTask = task;

  try {
    await task.promise;
  } catch (err) {
    if (err.name !== "RenderingCancelledException") throw err;
    return;
  }

  if (version !== renderVersion) return;

  renderTask = null;

  setStatus(`Page ${page} / ${pdfDoc.numPages}`);

  await drawHighlights(pdfPage, viewport);
}

async function drawHighlights(pdfPage, viewport) {
  const layer = $("highlightLayer");
  layer.replaceChildren();

  if (!query || !matches.length) return;

  const text = await pdfPage.getTextContent();

  for (const item of text.items) {
    if (!item.str?.toLowerCase().includes(query)) continue;

    const transform = pdfjs.Util.transform(
      viewport.transform,
      item.transform
    );

    const height = Math.hypot(transform[2], transform[3]);

    const div = document.createElement("div");
    div.className = "search-highlight";
    div.style.left = transform[4] + "px";
    div.style.top = (transform[5] - height) + "px";
    div.style.width = (item.width * viewport.scale) + "px";
    div.style.height = height + "px";

    layer.appendChild(div);
  }
}

async function goToPage(number) {
  if (!pdfDoc) {
    throw new Error("Open a PDF first.");
  }

  page = Math.max(1, Math.min(pdfDoc.numPages, number));

  await renderPage();
}

// PDF SEARCH

async function searchPDF() {
  if (!pdfDoc) {
    throw new Error("Open a PDF first.");
  }

  query = $("searchInput").value.trim().toLowerCase();

  if (!query) return;

  matches = [];
  matchIndex = 0;

  $("searchStatus").textContent = "Searching...";

  for (let i = 1; i <= pdfDoc.numPages; i++) {
    const p = await pdfDoc.getPage(i);
    const text = await p.getTextContent();

    if (text.items.some(item =>
      item.str?.toLowerCase().includes(query)
    )) {
      matches.push(i);
    }
  }

  if (!matches.length) {
    $("searchStatus").textContent = "No results found.";
    return;
  }

  await showMatch();
}

async function showMatch() {
  page = matches[matchIndex];

  await renderPage();

  $("searchStatus").textContent =
    `Match ${matchIndex + 1} of ${matches.length} | Page ${page}`;
}

// CAD VIEWER

async function openCAD(file) {
  const ext = file.name.split(".").pop().toLowerCase();

  if (!["dwg", "dxf"].includes(ext)) {
    throw new Error("Only DWG and DXF files are supported.");
  }

  $("cadStatus").textContent = "Loading CAD engine...";

  const [{ CadViewer }, { dwgConverter }] = await Promise.all([
    import("@cadview/core"),
    import("@cadview/dwg")
  ]);

  viewer.hidden = true;
  $("cadViewerSection").hidden = false;

  const cadCanvas = $("cadCanvas");

  if (cadViewer) {
    cadViewer.destroy();
    cadViewer = null;
  }

  cadCanvas.width = Math.max(
    600,
    Math.floor(cadCanvas.clientWidth * devicePixelRatio)
  );

  cadCanvas.height = Math.max(
    400,
    Math.floor(cadCanvas.clientHeight * devicePixelRatio)
  );

  cadViewer = new CadViewer(cadCanvas, {
    theme: "dark",
    initialTool: "pan",
    formatConverters: [dwgConverter]
  });

  $("cadStatus").textContent = "Opening " + file.name;

  await cadViewer.loadFile(file);
  cadViewer.fitToView();

  $("fitCADBtn").disabled = false;
  $("downloadBtn").disabled = true;

  setStatus("CAD Viewer");

  $("cadStatus").textContent =
    file.name + " opened successfully.";
}

// Pinch zoom: two fingers.

let touchStartDistance = 0;
let touchStartZoom = 1;
let pinchActive = false;

function getDistance(touches) {
  return Math.hypot(
    touches[0].clientX - touches[1].clientX,
    touches[0].clientY - touches[1].clientY
  );
}

viewer.addEventListener("touchstart", e => {
  if (e.touches.length === 2) {
    pinchActive = true;
    touchStartDistance = getDistance(e.touches);
    touchStartZoom = zoom;
  }
}, { passive: true });

viewer.addEventListener("touchmove", e => {
  if (!pinchActive || e.touches.length !== 2) return;

  e.preventDefault();

  const ratio = getDistance(e.touches) / touchStartDistance;

  zoom = Math.max(0.5, Math.min(5, touchStartZoom * ratio));

  const container = $("pageContainer");
  container.style.transform = `scale(${zoom / touchStartZoom})`;
}, { passive: false });

viewer.addEventListener("touchend", e => {
  if (e.touches.length < 2 && pinchActive) {
    pinchActive = false;
    $("pageContainer").style.transform = "none";
    renderPage().catch(showError);
  }
}, { passive: true });

// STARTUP

async function start() {
  try {
    $("errorStatus").textContent = "";
    setStatus("PDF MASTER PRO Ready");
    console.log("PDF MASTER PRO buttons initialized.");
  } catch (error) {
    showError(error);
  }
}

start();
