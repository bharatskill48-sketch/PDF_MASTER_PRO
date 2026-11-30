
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
let resizeTimer;

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 8;
const MAX_DPR = 3;
const MAX_PIXELS = 16000000;

function status(text) {
  if ($("pageStatus")) $("pageStatus").textContent = text;
}

function showError(err) {
  console.error("PDF MASTER PRO:", err);

  if ($("errorStatus")) {
    $("errorStatus").textContent =
      err?.message || String(err);
  }
}

function clearError() {
  if ($("errorStatus")) $("errorStatus").textContent = "";
}

function showViewer() {
  viewer.hidden = false;

  if ($("cadViewerSection")) {
    $("cadViewerSection").hidden = true;
  }

  document.body.classList.add("pdf-fullscreen");
}

function distance(touches) {
  return Math.hypot(
    touches[0].clientX - touches[1].clientX,
    touches[0].clientY - touches[1].clientY
  );
}

// OPEN PDF

$("openBtn")?.addEventListener("click", () => {
  $("fileInput")?.click();
});

$("fileInput")?.addEventListener("change", async e => {
  const selected = e.target.files?.[0];
  if (!selected) return;

  if (
    selected.type !== "application/pdf" &&
    !selected.name.toLowerCase().endsWith(".pdf")
  ) {
    showError(new Error("Please select a valid PDF."));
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
      try {
        renderTask.cancel();
      } catch {}
    }

    await renderQueue.catch(() => {});

    pdf = newPdf;
    file = selected;
    pageNumber = 1;
    zoom = 1;
    fitMode = "page";
    query = "";
    matches = [];
    matchIndex = 0;

    if ($("searchInput")) {
      $("searchInput").value = "";
    }

    if ($("searchStatus")) {
      $("searchStatus").textContent = "";
    }

    highlightLayer?.replaceChildren();

    showViewer();

    if (oldPdf) {
      try {
        await oldPdf.destroy();
      } catch {}
    }

    await new Promise(resolve =>
      requestAnimationFrame(resolve)
    );

    await renderPage();

  } catch (err) {
    showError(err);
    status("PDF Open Failed");
  }

  e.target.value = "";
});

// FIT PAGE

function getFitScale(page) {
  const base = page.getViewport({ scale: 1 });

  const width = Math.max(100, viewer.clientWidth - 20);
  const height = Math.max(100, viewer.clientHeight - 20);

  if (fitMode === "width") {
    return width / base.width;
  }

  return Math.min(
    width / base.width,
    height / base.height
  );
}

// RENDER PDF

function renderPage() {
  if (!pdf || !canvas || !ctx) {
    return Promise.resolve();
  }

  const version = ++renderVersion;

  if (renderTask) {
    try {
      renderTask.cancel();
    } catch {}
  }

  const job = async () => {
    if (version !== renderVersion || !pdf) return;

    const activePdf = pdf;

    try {
      status("Rendering page...");

      const page = await activePdf.getPage(pageNumber);

      if (
        version !== renderVersion ||
        activePdf !== pdf
      ) return;

      const scale = getFitScale(page) * zoom;
      const viewport = page.getViewport({ scale });

      let dpr = Math.min(
        window.devicePixelRatio || 1,
        MAX_DPR
      );

      const totalPixels =
        viewport.width *
        viewport.height *
        dpr *
        dpr;

      if (totalPixels > MAX_PIXELS) {
        dpr *= Math.sqrt(MAX_PIXELS / totalPixels);
      }

      const pixelWidth = Math.max(
        1,
        Math.floor(viewport.width * dpr)
      );

      const pixelHeight = Math.max(
        1,
        Math.floor(viewport.height * dpr)
      );

      canvas.width = pixelWidth;
      canvas.height = pixelHeight;

      canvas.style.width = `${viewport.width}px`;
      canvas.style.height = `${viewport.height}px`;

      container.style.width = `${viewport.width}px`;
      container.style.height = `${viewport.height}px`;

      if (highlightLayer) {
        highlightLayer.style.width = `${viewport.width}px`;
        highlightLayer.style.height = `${viewport.height}px`;
        highlightLayer.replaceChildren();
      }

      // IMPORTANT: Reset canvas transform.
      // PDF.js receives the device-pixel scaling separately.

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, pixelWidth, pixelHeight);

      const task = page.render({
        canvasContext: ctx,
        viewport,
        transform: dpr !== 1
          ? [dpr, 0, 0, dpr, 0, 0]
          : null,
        background: "rgb(255,255,255)"
      });

      renderTask = task;

      await task.promise;

      if (
        version !== renderVersion ||
        activePdf !== pdf
      ) return;

      renderTask = null;

      status(
        `Page ${pageNumber} / ${activePdf.numPages} | ${Math.round(zoom * 100)}%`
      );

      await highlight(page, viewport, version);

      page.cleanup();

    } catch (err) {
      if (
        err?.name !== "RenderingCancelledException" &&
        version === renderVersion
      ) {
        renderTask = null;
        showError(err);
        status("Rendering Failed");
      }
    }
  };

  renderQueue = renderQueue.then(job, job);

  return renderQueue;
}

// SEARCH HIGHLIGHT

async function highlight(page, viewport, version) {
  if (!highlightLayer || !query) return;

  const content = await page.getTextContent();

  if (version !== renderVersion) return;

  const fragment = document.createDocumentFragment();

  for (const item of content.items) {
    if (
      !item.str ||
      !item.str.toLowerCase().includes(query)
    ) continue;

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
    mark.style.left = `${transform[4]}px`;
    mark.style.top = `${transform[5] - height}px`;
    mark.style.width =
      `${Math.abs(item.width * viewport.scale)}px`;
    mark.style.height = `${height}px`;

    fragment.appendChild(mark);
  }

  if (version === renderVersion) {
    highlightLayer.replaceChildren(fragment);
  }
}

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

// ZOOM

function setZoom(value) {
  if (!pdf) return;

  zoom = Math.max(
    MIN_ZOOM,
    Math.min(MAX_ZOOM, value)
  );

  fitMode = "page";

  renderPage();
}

$("zoomInBtn")?.addEventListener("click", () => {
  setZoom(zoom * 1.25);
});

$("zoomOutBtn")?.addEventListener("click", () => {
  setZoom(zoom / 1.25);
});

$("fitPageBtn")?.addEventListener("click", () => {
  zoom = 1;
  fitMode = "page";
  renderPage();
});

$("fitWidthBtn")?.addEventListener("click", () => {
  zoom = 1;
  fitMode = "width";
  renderPage();
});

// PINCH ZOOM

let pinchStart = 0;
let pinchZoom = 1;
let pinchCurrent = 1;
let pinchActive = false;

viewer?.addEventListener("touchstart", e => {
  if (e.touches.length === 2 && pdf) {
    pinchStart = distance(e.touches);
    pinchZoom = zoom;
    pinchCurrent = zoom;
    pinchActive = true;

    if (renderTask) {
      try {
        renderTask.cancel();
      } catch {}
    }
  }
}, { passive: true });

viewer?.addEventListener("touchmove", e => {
  if (
    !pinchActive ||
    e.touches.length !== 2 ||
    !pinchStart
  ) return;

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

// DOUBLE TAP

let lastTap = 0;

viewer?.addEventListener("touchend", e => {
  if (
    e.changedTouches.length !== 1 ||
    pinchActive ||
    !pdf
  ) return;

  const now = Date.now();

  if (now - lastTap < 280) {
    setZoom(zoom > 1 ? 1 : 2);
  }

  lastTap = now;
}, { passive: true });

// SEARCH

$("searchBtn")?.addEventListener("click", async () => {
  if (!pdf) {
    status("Open PDF first");
    return;
  }

  query =
    $("searchInput")?.value.trim().toLowerCase() || "";

  if (!query) return;

  matches = [];
  matchIndex = 0;

  const activePdf = pdf;

  $("searchBtn").disabled = true;
  status("Searching...");

  try {
    for (
      let i = 1;
      i <= activePdf.numPages;
      i++
    ) {
      if (activePdf !== pdf) return;

      const page = await activePdf.getPage(i);
      const content = await page.getTextContent();

      if (
        content.items.some(item =>
          item.str?.toLowerCase().includes(query)
        )
      ) {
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
    showError(err);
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

  matchIndex =
    (matchIndex - 1 + matches.length) % matches.length;

  await showMatch();
});

// DOWNLOAD ORIGINAL PDF

$("downloadBtn")?.addEventListener("click", () => {
  if (!file) {
    status("Open PDF first");
    return;
  }

  const url = URL.createObjectURL(file);
  const link = document.createElement("a");

  link.href = url;
  link.download = file.name;

  document.body.appendChild(link);
  link.click();
  link.remove();

  setTimeout(() => URL.revokeObjectURL(url), 3000);
});

// CAD FILE SELECT

$("openCADBtn")?.addEventListener("click", () => {
  $("cadFileInput")?.click();
});

$("cadFileInput")?.addEventListener("change", e => {
  const selected = e.target.files?.[0];
  if (!selected) return;

  viewer.hidden = true;
  document.body.classList.remove("pdf-fullscreen");

  if ($("cadViewerSection")) {
    $("cadViewerSection").hidden = false;
  }

  if ($("cadStatus")) {
    $("cadStatus").textContent =
      `${selected.name} selected. CAD rendering engine is required to display this file.`;
  }

  e.target.value = "";
});

// WINDOW RESIZE

window.addEventListener("resize", () => {
  if (!pdf) return;

  clearTimeout(resizeTimer);

  resizeTimer = setTimeout(() => {
    renderPage();
  }, 250);
});

status("PDF MASTER PRO Ready");

console.log("PDF MASTER PRO - Viewer initialized");
