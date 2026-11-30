
import * as pdfjsLib from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import "./style.css";

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

const $ = id => document.getElementById(id);
const canvas = $("pdfCanvas");
const ctx = canvas.getContext("2d");
const viewer = $("viewer");
const container = $("pageContainer");

let pdf = null;
let file = null;
let pageNumber = 1;
let zoom = 1;
let renderTask = null;
let renderVersion = 0;
let matches = [];
let matchIndex = 0;
let query = "";
let rendering = Promise.resolve();

function message(text) {
  $("pageStatus").textContent = text;
}

function errorMessage(error) {
  console.error(error);
  $("errorStatus").textContent = error.message || String(error);
}

// OPEN PDF

$("openBtn").onclick = () => $("fileInput").click();

$("fileInput").onchange = async e => {
  const selected = e.target.files[0];
  if (!selected) return;

  try {
    message("Opening PDF...");
    $("errorStatus").textContent = "";

    const data = new Uint8Array(await selected.arrayBuffer());

    const newPdf = await pdfjsLib.getDocument({
      data,
      useSystemFonts: true
    }).promise;

    if (renderTask) {
      try { renderTask.cancel(); } catch {}
    }

    if (pdf) {
      try { await pdf.destroy(); } catch {}
    }

    pdf = newPdf;
    file = selected;
    pageNumber = 1;
    zoom = 1;
    matches = [];
    query = "";

    $("viewer").hidden = false;
    $("cadViewerSection").hidden = true;
    $("searchStatus").textContent = "";

    await renderPage();
  } catch (error) {
    errorMessage(error);
    message("PDF Open Failed");
  }

  e.target.value = "";
};

// RENDER PDF

function renderPage() {
  const version = ++renderVersion;

  if (!pdf) return Promise.resolve();

  if (renderTask) {
    try { renderTask.cancel(); } catch {}
  }

  const job = async () => {
    if (version !== renderVersion || !pdf) return;

    try {
      const activePdf = pdf;
      const page = await activePdf.getPage(pageNumber);

      if (version !== renderVersion) return;

      const baseViewport = page.getViewport({scale: 1});

      const fit = Math.min(
        1,
        (viewer.clientWidth - 20) / baseViewport.width
      );

      const scale = Math.max(0.1, fit) * zoom;
      const viewport = page.getViewport({scale});

      // High-resolution rendering
      const dpr = Math.min(window.devicePixelRatio || 1, 3);

      canvas.width = Math.round(viewport.width * dpr);
      canvas.height = Math.round(viewport.height * dpr);

      canvas.style.width = viewport.width + "px";
      canvas.style.height = viewport.height + "px";

      container.style.width = viewport.width + "px";
      container.style.height = viewport.height + "px";

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const task = page.render({
        canvasContext: ctx,
        viewport
      });

      renderTask = task;
      await task.promise;

      if (version !== renderVersion) return;

      renderTask = null;

      message(`Page ${pageNumber} / ${activePdf.numPages}`);

      await highlight(page, viewport);
    } catch (error) {
      if (error.name !== "RenderingCancelledException") {
        errorMessage(error);
      }
    }
  };

  rendering = rendering.then(job, job);
  return rendering;
}

// SEARCH HIGHLIGHTS

async function highlight(page, viewport) {
  $("highlightLayer").replaceChildren();

  if (!query) return;

  const content = await page.getTextContent();

  for (const item of content.items) {
    if (!item.str.toLowerCase().includes(query)) continue;

    const transform = pdfjsLib.Util.transform(
      viewport.transform,
      item.transform
    );

    const height = Math.hypot(transform[2], transform[3]);

    const mark = document.createElement("div");
    mark.className = "search-highlight";
    mark.style.left = transform[4] + "px";
    mark.style.top = transform[5] - height + "px";
    mark.style.width = item.width * viewport.scale + "px";
    mark.style.height = height + "px";

    $("highlightLayer").appendChild(mark);
  }
}

// PAGE BUTTONS

$("nextBtn").onclick = () => {
  if (pdf) {
    pageNumber = Math.min(pdf.numPages, pageNumber + 1);
    renderPage();
  }
};

$("prevBtn").onclick = () => {
  if (pdf) {
    pageNumber = Math.max(1, pageNumber - 1);
    renderPage();
  }
};

// SEARCH

$("searchBtn").onclick = async () => {
  if (!pdf) {
    message("Open PDF first");
    return;
  }

  query = $("searchInput").value.trim().toLowerCase();
  if (!query) return;

  matches = [];
  matchIndex = 0;

  $("searchBtn").disabled = true;
  message("Searching...");

  try {
    const activePdf = pdf;

    for (let i = 1; i <= activePdf.numPages; i++) {
      if (activePdf !== pdf) return;

      const page = await activePdf.getPage(i);
      const text = await page.getTextContent();

      if (text.items.some(x => x.str.toLowerCase().includes(query))) {
        matches.push(i);
      }
    }

    if (!matches.length) {
      $("searchStatus").textContent = "No results found";
      return;
    }

    await showMatch();
  } catch (error) {
    errorMessage(error);
  } finally {
    $("searchBtn").disabled = false;
  }
};

async function showMatch() {
  pageNumber = matches[matchIndex];
  await renderPage();

  $("searchStatus").textContent =
    `Match ${matchIndex + 1} of ${matches.length}`;
}

$("nextMatchBtn").onclick = async () => {
  if (!matches.length) return;
  matchIndex = (matchIndex + 1) % matches.length;
  await showMatch();
};

$("previousMatchBtn").onclick = async () => {
  if (!matches.length) return;
  matchIndex = (matchIndex - 1 + matches.length) % matches.length;
  await showMatch();
};

// DOWNLOAD ORIGINAL PDF

$("downloadBtn")?.addEventListener("click", () => {
  if (!file) return;

  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  a.click();

  setTimeout(() => URL.revokeObjectURL(url), 2000);
});

// PINCH ZOOM

let startDistance = 0;
let startZoom = 1;
let lastZoom = 1;

function distance(t) {
  return Math.hypot(
    t[0].clientX - t[1].clientX,
    t[0].clientY - t[1].clientY
  );
}

viewer.addEventListener("touchstart", e => {
  if (e.touches.length === 2) {
    startDistance = distance(e.touches);
    startZoom = zoom;
    lastZoom = zoom;
  }
}, {passive: true});

viewer.addEventListener("touchmove", e => {
  if (e.touches.length !== 2 || !startDistance) return;

  e.preventDefault();

  lastZoom = Math.max(
    0.4,
    Math.min(5, startZoom * distance(e.touches) / startDistance)
  );

  container.style.transformOrigin = "top center";
  container.style.transform = `scale(${lastZoom / zoom})`;
}, {passive: false});

viewer.addEventListener("touchend", e => {
  if (e.touches.length < 2 && startDistance) {
    zoom = lastZoom;
    startDistance = 0;
    container.style.transform = "none";
    renderPage();
  }
}, {passive: true});

// CAD FILE SELECT

$("openCADBtn").onclick = () => $("cadFileInput").click();

$("cadFileInput").onchange = e => {
  const cadFile = e.target.files[0];
  if (!cadFile) return;

  $("viewer").hidden = true;
  $("cadViewerSection").hidden = false;

  $("cadStatus").textContent =
    `${cadFile.name} selected. A compatible CAD rendering engine is required to display this drawing.`;

  e.target.value = "";
};

message("PDF MASTER PRO Ready");
console.log("PDF MASTER PRO loaded");
