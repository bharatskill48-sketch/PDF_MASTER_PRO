
import * as pdfjsLib from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import "./style.css";

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

const $ = id => document.getElementById(id);

const canvas = $("pdfCanvas");
const viewer = $("viewer");
const container = $("pageContainer");
const highlightLayer = $("highlightLayer");
const ctx = canvas?.getContext("2d", { alpha: false });

let pdf = null;
let file = null;
let pageNumber = 1;
let zoom = 1;
let fitMode = "page";
let renderTask = null;
let renderVersion = 0;
let renderQueue = Promise.resolve();
let query = "";
let matches = [];
let matchIndex = 0;
let pinchStart = 0;
let pinchZoom = 1;
let pinchCurrent = 1;
let pinchActive = false;
let resizeTimer;

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 8;
const MAX_DPR = 3;
const MAX_PIXELS = 16000000;

function status(text) {
  if ($("pageStatus")) $("pageStatus").textContent = text;
}

function error(error) {
  console.error(error);
  if ($("errorStatus")) {
    $("errorStatus").textContent =
      error?.message || String(error);
  }
}

function clearError() {
  if ($("errorStatus")) $("errorStatus").textContent = "";
}

function distance(touches) {
  return Math.hypot(
    touches[0].clientX - touches[1].clientX,
    touches[0].clientY - touches[1].clientY
  );
}

function showPDFViewer() {
  viewer.hidden = false;
  if ($("cadViewerSection")) {
    $("cadViewerSection").hidden = true;
  }
}

function updateStatus() {
  if (!pdf) return;

  status(
    `Page ${pageNumber} / ${pdf.numPages} | ${Math.round(zoom * 100)}%`
  );
}

function fitScale(page) {
  const base = page.getViewport({ scale: 1 });

  const width = Math.max(150, viewer.clientWidth - 24);
  const height = Math.max(150, viewer.clientHeight - 24);

  if (fitMode === "width") {
    return width / base.width;
  }

  return Math.min(
    width / base.width,
    height / base.height
  );
}

// PDF OPEN

if ($("openBtn") && $("fileInput")) {
  $("openBtn").addEventListener("click", () => {
    $("fileInput").click();
  });

  $("fileInput").addEventListener("change", async e => {
    const selected = e.target.files?.[0];
    if (!selected) return;

    if (selected.type !== "application/pdf" &&
        !selected.name.toLowerCase().endsWith(".pdf")) {
      error(new Error("Please select a valid PDF file."));
      e.target.value = "";
      return;
    }

    try {
      clearError();
      status("Opening PDF...");

      const data = new Uint8Array(
        await selected.arrayBuffer()
      );

      const loadingTask = pdfjsLib.getDocument({
        data,
        useSystemFonts: true,
        isEvalSupported: false
      });

      const newPdf = await loadingTask.promise;

      const oldPdf = pdf;

      renderVersion++;
      if (renderTask) {
        try { renderTask.cancel(); } catch {}
      }

      await renderQueue.catch(() => {});

      pdf = newPdf;
      file = selected;
      pageNumber = 1;
      zoom = 1;
      fitMode = "page";
      matches = [];
      matchIndex = 0;
      query = "";

      if ($("searchInput")) $("searchInput").value = "";
      if ($("searchStatus")) $("searchStatus").textContent = "";

      highlightLayer?.replaceChildren();

      showPDFViewer();

      if (oldPdf) {
        try { await oldPdf.destroy(); } catch {}
      }

      await renderPage();

    } catch (err) {
      error(err);
      status("PDF Open Failed");
    }

    e.target.value = "";
  });
}

// HIGH QUALITY PDF RENDER

function renderPage() {
  if (!pdf || !canvas || !ctx) {
    return Promise.resolve();
  }

  const version = ++renderVersion;

  if (renderTask) {
    try { renderTask.cancel(); } catch {}
  }

  const job = async () => {
    if (version !== renderVersion || !pdf) return;

    const activePdf = pdf;

    try {
      const page = await activePdf.getPage(pageNumber);

      if (version !== renderVersion || activePdf !== pdf) return;

      const scale = fitScale(page) * zoom;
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

      const width = Math.max(1, Math.floor(viewport.width * dpr));
      const height = Math.max(1, Math.floor(viewport.height * dpr));

      canvas.width = width;
      canvas.height = height;

      canvas.style.width = `${viewport.width}px`;
      canvas.style.height = `${viewport.height}px`;

      container.style.width = `${viewport.width}px`;
      container.style.height = `${viewport.height}px`;

      if (highlightLayer) {
        highlightLayer.style.width = `${viewport.width}px`;
        highlightLayer.style.height = `${viewport.height}px`;
        highlightLayer.replaceChildren();
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const task = page.render({
        canvasContext: ctx,
        viewport,
        background: "#ffffff"
      });

      renderTask = task;

      await task.promise;

      if (version !== renderVersion || activePdf !== pdf) return;

      renderTask = null;

      updateStatus();

      await highlight(page, viewport, version);

      page.cleanup();

    } catch (err) {
      if (err?.name !== "RenderingCancelledException") {
        if (version === renderVersion) error(err);
      }
    }
  };

  renderQueue = renderQueue.then(job, job);
  return renderQueue;
}

// TEXT SEARCH HIGHLIGHT

async function highlight(page, viewport, version) {
  if (!highlightLayer || !query) return;

  const content = await page.getTextContent();

  if (version !== renderVersion) return;

  const fragment = document.createDocumentFragment();

  for (const item of content.items) {
    if (!item.str ||
        !item.str.toLowerCase().includes(query)) continue;

    const transform = pdfjsLib.Util.transform(
      viewport.transform,
      item.transform
    );

    const h = Math.hypot(transform[2], transform[3]);

    const mark = document.createElement("div");
    mark.className = "search-highlight";
    mark.style.left = `${transform[4]}px`;
    mark.style.top = `${transform[5] - h}px`;
    mark.style.width = `${Math.abs(item.width * viewport.scale)}px`;
    mark.style.height = `${h}px`;

    fragment.appendChild(mark);
  }

  if (version === renderVersion) {
    highlightLayer.replaceChildren(fragment);
  }
}

// ZOOM

function setZoom(value) {
  zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, value));
  fitMode = "page";

  if (viewer) {
    viewer.scrollTop = 0;
    viewer.scrollLeft = 0;
  }

  renderPage();
}

$("zoomInBtn")?.addEventListener("click", () => {
  setZoom(zoom * 1.25);
});

$("zoomOutBtn")?.addEventListener("click", () => {
  setZoom(zoom / 1.25);
});

$("fitPageBtn")?.addEventListener("click", () => {
  fitMode = "page";
  zoom = 1;
  renderPage();
});

$("fitWidthBtn")?.addEventListener("click", () => {
  fitMode = "width";
  zoom = 1;
  renderPage();
});

// TOUCH PINCH ZOOM

viewer?.addEventListener("touchstart", e => {
  if (e.touches.length === 2 && pdf) {
    pinchStart = distance(e.touches);
    pinchZoom = zoom;
    pinchCurrent = zoom;
    pinchActive = true;

    if (renderTask) {
      try { renderTask.cancel(); } catch {}
    }
  }
}, { passive: true });

viewer?.addEventListener("touchmove", e => {
  if (!pinchActive || e.touches.length !== 2) return;

  e.preventDefault();

  pinchCurrent = Math.max(
    MIN_ZOOM,
    Math.min(
      MAX_ZOOM,
      pinchZoom * distance(e.touches) / pinchStart
    )
  );

  container.style.transformOrigin = "top left";
  container.style.transform =
    `scale(${pinchCurrent / zoom})`;

}, { passive: false });

function finishPinch() {
  if (!pinchActive) return;

  zoom = pinchCurrent;
  pinchActive = false;
  pinchStart = 0;

  container.style.transform = "none";
  renderPage();
}

viewer?.addEventListener("touchend", e => {
  if (pinchActive && e.touches.length < 2) {
    finishPinch();
  }
}, { passive: true });

viewer?.addEventListener("touchcancel", finishPinch);

// DOUBLE TAP ZOOM

let lastTap = 0;

viewer?.addEventListener("touchend", e => {
  if (e.changedTouches.length !== 1 || pinchActive) return;

  const now = Date.now();

  if (now - lastTap < 280 && pdf) {
    setZoom(zoom > 1 ? 1 : 2);
  }

  lastTap = now;
}, { passive: true });

// PAGE NAVIGATION

$("nextBtn")?.addEventListener("click", () => {
  if (!pdf || pageNumber >= pdf.numPages) return;

  pageNumber++;
  viewer.scrollTop = 0;
  viewer.scrollLeft = 0;
  renderPage();
});

$("prevBtn")?.addEventListener("click", () => {
  if (!pdf || pageNumber <= 1) return;

  pageNumber--;
  viewer.scrollTop = 0;
  viewer.scrollLeft = 0;
  renderPage();
});

// PAGE NUMBER INPUT (OPTIONAL)

$("pageNumberInput")?.addEventListener("change", e => {
  if (!pdf) return;

  const number = Number(e.target.value);

  if (!Number.isInteger(number)) return;

  pageNumber = Math.max(1, Math.min(pdf.numPages, number));
  renderPage();
});

// SEARCH

$("searchBtn")?.addEventListener("click", async () => {
  if (!pdf) {
    status("Open PDF first");
    return;
  }

  query = $("searchInput")?.value.trim().toLowerCase() || "";

  if (!query) return;

  matches = [];
  matchIndex = 0;

  const activePdf = pdf;
  $("searchBtn").disabled = true;
  status("Searching PDF...");

  try {
    for (let i = 1; i <= activePdf.numPages; i++) {
      if (activePdf !== pdf) return;

      const page = await activePdf.getPage(i);
      const content = await page.getTextContent();

      if (content.items.some(item =>
        item.str?.toLowerCase().includes(query)
      )) {
        matches.push(i);
      }

      page.cleanup();
    }

    if (!matches.length) {
      $("searchStatus").textContent = "No results found";
      highlightLayer?.replaceChildren();
      status("No matching text");
      return;
    }

    await showMatch();

  } catch (err) {
    error(err);
  } finally {
    $("searchBtn").disabled = false;
  }
});

async function showMatch() {
  if (!matches.length) return;

  pageNumber = matches[matchIndex];
  await renderPage();

  if ($("searchStatus")) {
    $("searchStatus").textContent =
      `Match ${matchIndex + 1} of ${matches.length}`;
  }
}

$("nextMatchBtn")?.addEventListener("click", async () => {
  if (!matches.length) return;
  matchIndex = (matchIndex + 1) % matches.length;
  await showMatch();
});

$("previousMatchBtn")?.addEventListener("click", async () => {
  if (!matches.length) return;
  matchIndex = (matchIndex - 1 + matches.length) % matches.length;
  await showMatch();
});

// DOWNLOAD ORIGINAL PDF

$("downloadBtn")?.addEventListener("click", () => {
  if (!file) return;

  const url = URL.createObjectURL(file);
  const a = document.createElement("a");

  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();

  setTimeout(() => URL.revokeObjectURL(url), 3000);
});

// CAD FILE SELECT

$("openCADBtn")?.addEventListener("click", () => {
  $("cadFileInput")?.click();
});

$("cadFileInput")?.addEventListener("change", e => {
  const cadFile = e.target.files?.[0];
  if (!cadFile) return;

  viewer.hidden = true;

  if ($("cadViewerSection")) {
    $("cadViewerSection").hidden = false;
  }

  if ($("cadStatus")) {
    $("cadStatus").textContent =
      `${cadFile.name} selected. A CAD rendering engine is required.`;
  }

  e.target.value = "";
});

// RESIZE

window.addEventListener("resize", () => {
  if (!pdf) return;

  clearTimeout(resizeTimer);

  resizeTimer = setTimeout(() => {
    renderPage();
  }, 250);
});

status("PDF MASTER PRO Ready");
console.log("PDF MASTER PRO Viewer Ready");
