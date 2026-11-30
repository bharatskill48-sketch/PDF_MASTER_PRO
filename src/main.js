
import * as pdfjsLib from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import "./style.css";

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

const $ = id => document.getElementById(id);

const canvas = $("pdfCanvas");
const ctx = canvas.getContext("2d", { alpha: false });
const viewer = $("viewer");
const container = $("pageContainer");
const highlightLayer = $("highlightLayer");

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

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 8;
const MAX_DPR = 3;
const MAX_PIXELS = 16000000;

function message(text) {
  $("pageStatus").textContent = text;
}

function errorMessage(error) {
  console.error(error);
  $("errorStatus").textContent =
    error.message || String(error);
}

function distance(t) {
  return Math.hypot(
    t[0].clientX - t[1].clientX,
    t[0].clientY - t[1].clientY
  );
}

// FULL SCREEN VIEW

function showPDFViewer() {
  $("viewer").hidden = false;
  $("cadViewerSection").hidden = true;

  if (document.documentElement.requestFullscreen) {
    document.documentElement.requestFullscreen().catch(() => {});
  }
}

// OPEN PDF

$("openBtn").onclick = () => $("fileInput").click();

$("fileInput").onchange = async e => {
  const selected = e.target.files[0];
  if (!selected) return;

  try {
    message("Opening PDF...");
    $("errorStatus").textContent = "";

    const data = new Uint8Array(
      await selected.arrayBuffer()
    );

    const newPdf = await pdfjsLib.getDocument({
      data,
      useSystemFonts: true,
      isEvalSupported: false
    }).promise;

    if (renderTask) {
      try { renderTask.cancel(); } catch {}
    }

    const oldPdf = pdf;
    pdf = newPdf;

    if (oldPdf) {
      try { await oldPdf.destroy(); } catch {}
    }

    file = selected;
    pageNumber = 1;
    zoom = 1;
    matches = [];
    matchIndex = 0;
    query = "";

    $("searchStatus").textContent = "";
    highlightLayer.replaceChildren();

    showPDFViewer();

    await new Promise(resolve =>
      requestAnimationFrame(resolve)
    );

    await renderPage();

  } catch (error) {
    errorMessage(error);
    message("PDF Open Failed");
  }

  e.target.value = "";
};

// FULL SCREEN FIT + HIGH QUALITY RENDER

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

      const base = page.getViewport({ scale: 1 });

      const availableWidth = Math.max(
        100,
        viewer.clientWidth - 12
      );

      const availableHeight = Math.max(
        100,
        viewer.clientHeight - 12
      );

      // Fit complete PDF page inside mobile screen
      const fit = Math.min(
        availableWidth / base.width,
        availableHeight / base.height
      );

      const scale = fit * zoom;
      const viewport = page.getViewport({ scale });

      let dpr = Math.min(
        window.devicePixelRatio || 1,
        MAX_DPR
      );

      const pixels =
        viewport.width * viewport.height * dpr * dpr;

      if (pixels > MAX_PIXELS) {
        dpr *= Math.sqrt(MAX_PIXELS / pixels);
      }

      canvas.width = Math.max(
        1,
        Math.round(viewport.width * dpr)
      );

      canvas.height = Math.max(
        1,
        Math.round(viewport.height * dpr)
      );

      canvas.style.width = viewport.width + "px";
      canvas.style.height = viewport.height + "px";

      container.style.width = viewport.width + "px";
      container.style.height = viewport.height + "px";

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const task = page.render({
        canvasContext: ctx,
        viewport,
        background: "rgb(255,255,255)"
      });

      renderTask = task;

      await task.promise;

      if (version !== renderVersion) return;

      renderTask = null;

      message(
        `Page ${pageNumber} / ${activePdf.numPages} | ${zoom.toFixed(1)}x`
      );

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
  highlightLayer.replaceChildren();

  if (!query) return;

  const content = await page.getTextContent();

  for (const item of content.items) {
    if (!item.str ||
        !item.str.toLowerCase().includes(query)) continue;

    const transform = pdfjsLib.Util.transform(
      viewport.transform,
      item.transform
    );

    const height = Math.hypot(
      transform[2],
      transform[3]
    );

    const mark = document.createElement("div");

    mark.className = "search-highlight";
    mark.style.left = transform[4] + "px";
    mark.style.top = transform[5] - height + "px";
    mark.style.width =
      item.width * viewport.scale + "px";
    mark.style.height = height + "px";

    highlightLayer.appendChild(mark);
  }
}

// PAGE NAVIGATION

$("nextBtn").onclick = () => {
  if (!pdf) return;

  pageNumber = Math.min(
    pdf.numPages,
    pageNumber + 1
  );

  viewer.scrollTop = 0;
  viewer.scrollLeft = 0;
  renderPage();
};

$("prevBtn").onclick = () => {
  if (!pdf) return;

  pageNumber = Math.max(1, pageNumber - 1);

  viewer.scrollTop = 0;
  viewer.scrollLeft = 0;
  renderPage();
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

      if (text.items.some(item =>
        item.str.toLowerCase().includes(query)
      )) {
        matches.push(i);
      }
    }

    if (!matches.length) {
      $("searchStatus").textContent = "No results found";
      highlightLayer.replaceChildren();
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

  matchIndex =
    (matchIndex + 1) % matches.length;

  await showMatch();
};

$("previousMatchBtn").onclick = async () => {
  if (!matches.length) return;

  matchIndex =
    (matchIndex - 1 + matches.length) % matches.length;

  await showMatch();
};

// DOWNLOAD

$("downloadBtn")?.addEventListener("click", () => {
  if (!file) return;

  const url = URL.createObjectURL(file);
  const a = document.createElement("a");

  a.href = url;
  a.download = file.name;
  a.click();

  setTimeout(() => URL.revokeObjectURL(url), 2000);
});

// SMOOTH TWO-FINGER PINCH ZOOM

let startDistance = 0;
let startZoom = 1;
let lastZoom = 1;
let zooming = false;

viewer.addEventListener("touchstart", e => {
  if (e.touches.length === 2 && pdf) {
    startDistance = distance(e.touches);
    startZoom = zoom;
    lastZoom = zoom;
    zooming = true;

    if (renderTask) {
      try { renderTask.cancel(); } catch {}
    }
  }
}, { passive: true });

viewer.addEventListener("touchmove", e => {
  if (!zooming ||
      e.touches.length !== 2 ||
      !startDistance) return;

  e.preventDefault();

  lastZoom = Math.max(
    MIN_ZOOM,
    Math.min(
      MAX_ZOOM,
      startZoom * distance(e.touches) / startDistance
    )
  );

  container.style.transformOrigin = "top left";
  container.style.transform =
    `scale(${lastZoom / zoom})`;

}, { passive: false });

viewer.addEventListener("touchend", e => {
  if (zooming && e.touches.length < 2) {
    zoom = lastZoom;
    zooming = false;
    startDistance = 0;

    container.style.transform = "none";
    renderPage();
  }
}, { passive: true });

viewer.addEventListener("touchcancel", () => {
  if (!zooming) return;

  zooming = false;
  startDistance = 0;
  container.style.transform = "none";
  renderPage();
}, { passive: true });

// CAD FILE SELECTION

$("openCADBtn").onclick = () =>
  $("cadFileInput").click();

$("cadFileInput").onchange = e => {
  const cadFile = e.target.files[0];
  if (!cadFile) return;

  $("viewer").hidden = true;
  $("cadViewerSection").hidden = false;

  $("cadStatus").textContent =
    `${cadFile.name} selected. CAD rendering engine is required to display this drawing.`;

  e.target.value = "";
};

// SCREEN RESIZE

let resizeTimer;

window.addEventListener("resize", () => {
  if (!pdf || zoom !== 1) return;

  clearTimeout(resizeTimer);

  resizeTimer = setTimeout(() => {
    renderPage();
  }, 200);
});

message("PDF MASTER PRO Ready");
console.log("PDF MASTER PRO Full Screen Ready");
