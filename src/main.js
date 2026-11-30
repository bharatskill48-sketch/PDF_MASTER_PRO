
import * as pdfjsLib from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import "./style.css";

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

// =====================================
// PDF MASTER PRO
// Android + Mobile + Desktop
// =====================================

const $ = id => document.getElementById(id);

const canvas = $("pdfCanvas");
const viewer = $("viewer");
const container = $("pageContainer");
const ctx = canvas?.getContext("2d", { alpha: false });

let pdf = null;
let file = null;
let pageNumber = 1;
let zoom = 1;
let fitMode = "page";

let renderTask = null;
let renderVersion = 0;
let renderQueue = Promise.resolve();

let matches = [];
let matchIndex = 0;
let query = "";

let resizeTimer;

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 8;
const MAX_DPR = 2.5;
const MAX_PIXELS = 12000000;

// =====================================
// STATUS
// =====================================

function status(message) {
  const el = $("status") || $("pageStatus");

  if (el) el.textContent = message;
}

function errorMessage(error) {
  console.error("PDF MASTER PRO:", error);

  const el = $("errorStatus");

  if (el) {
    el.textContent = error?.message || String(error);
  }

  status("Error: " + (error?.message || "Unknown error"));
}

function clearError() {
  const el = $("errorStatus");

  if (el) el.textContent = "";
}

// =====================================
// FILE OPENING
// =====================================

const fileInput = $("fileInput");

if (fileInput) {
  fileInput.addEventListener("change", async event => {

    const selected = event.target.files?.[0];

    if (!selected) return;

    try {
      clearError();

      status("Checking PDF file...");

      const name = selected.name.toLowerCase();

      if (!name.endsWith(".pdf")) {
        throw new Error("Please select a PDF file.");
      }

      if (selected.size === 0) {
        throw new Error("Selected file is empty.");
      }

      status("Reading PDF...");

      const buffer = await selected.arrayBuffer();

      const data = new Uint8Array(buffer);

      // Check PDF file signature
      const signature = new TextDecoder().decode(
        data.slice(0, 1024)
      );

      if (!signature.includes("%PDF-")) {
        throw new Error("Invalid PDF file. Please choose a valid PDF.");
      }

      status("Opening PDF...");

      const loadingTask = pdfjsLib.getDocument({
        data,
        useSystemFonts: true,
        isEvalSupported: false,
        stopAtErrors: true
      });

      const newPdf = await loadingTask.promise;

      const oldPdf = pdf;

      // Cancel previous rendering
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

      matches = [];
      matchIndex = 0;
      query = "";

      if ($("searchInput")) {
        $("searchInput").value = "";
      }

      if ($("searchStatus")) {
        $("searchStatus").textContent = "";
      }

      if (oldPdf) {
        try {
          await oldPdf.destroy();
        } catch {}
      }

      viewer.hidden = false;

      document.body.classList.add("pdf-fullscreen");

      // Wait for viewer layout
      await new Promise(resolve =>
        requestAnimationFrame(resolve)
      );

      await renderPage();

      status(
        `PDF Ready | ${pdf.numPages} Pages`
      );

    } catch (error) {

      errorMessage(error);

      status("PDF Opening Failed");

    } finally {

      // Allow selecting the same PDF again
      event.target.value = "";

    }

  });
}

// =====================================
// VIEWER SIZE
// =====================================

function getFitScale(page) {

  const base = page.getViewport({ scale: 1 });

  const width = Math.max(
    100,
    viewer.clientWidth - 20
  );

  const height = Math.max(
    100,
    viewer.clientHeight - 20
  );

  if (fitMode === "width") {
    return width / base.width;
  }

  return Math.min(
    width / base.width,
    height / base.height
  );
}

// =====================================
// PDF RENDER ENGINE
// =====================================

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

    if (version !== renderVersion || !pdf) {
      return;
    }

    const activePdf = pdf;

    try {

      status("Rendering PDF...");

      const page = await activePdf.getPage(pageNumber);

      if (
        version !== renderVersion ||
        activePdf !== pdf
      ) {
        return;
      }

      const fitScale = getFitScale(page);

      const scale = fitScale * zoom;

      const viewport = page.getViewport({
        scale
      });

      let dpr = Math.min(
        window.devicePixelRatio || 1,
        MAX_DPR
      );

      const pixels =
        viewport.width *
        viewport.height *
        dpr *
        dpr;

      if (pixels > MAX_PIXELS) {
        dpr *= Math.sqrt(MAX_PIXELS / pixels);
      }

      const width = Math.max(
        1,
        Math.floor(viewport.width * dpr)
      );

      const height = Math.max(
        1,
        Math.floor(viewport.height * dpr)
      );

      // Canvas resolution
      canvas.width = width;
      canvas.height = height;

      // Actual display size
      canvas.style.width =
        viewport.width + "px";

      canvas.style.height =
        viewport.height + "px";

      container.style.width =
        viewport.width + "px";

      container.style.height =
        viewport.height + "px";

      // Clear canvas
      ctx.setTransform(1, 0, 0, 1, 0, 0);

      ctx.fillStyle = "#ffffff";

      ctx.fillRect(0, 0, width, height);

      // PDF.js rendering
      const task = page.render({
        canvasContext: ctx,
        viewport: viewport,

        transform: [
          dpr, 0,
          0, dpr,
          0, 0
        ],

        background: "#ffffff"
      });

      renderTask = task;

      await task.promise;

      if (
        version !== renderVersion ||
        activePdf !== pdf
      ) {
        return;
      }

      renderTask = null;

      status(
        `Page ${pageNumber} / ${activePdf.numPages} | ${Math.round(zoom * 100)}%`
      );

      page.cleanup();

    } catch (error) {

      if (
        error?.name !== "RenderingCancelledException" &&
        version === renderVersion
      ) {

        renderTask = null;

        errorMessage(error);

      }

    }

  };

  renderQueue = renderQueue.then(job, job);

  return renderQueue;
}

// =====================================
// PAGE NAVIGATION
// =====================================

$("nextBtn")?.addEventListener("click", () => {

  if (!pdf) {
    status("Open a PDF first.");
    return;
  }

  if (pageNumber >= pdf.numPages) {
    status("Last page reached.");
    return;
  }

  pageNumber++;

  viewer.scrollTop = 0;
  viewer.scrollLeft = 0;

  renderPage();

});

$("prevBtn")?.addEventListener("click", () => {

  if (!pdf) {
    status("Open a PDF first.");
    return;
  }

  if (pageNumber <= 1) {
    status("First page reached.");
    return;
  }

  pageNumber--;

  viewer.scrollTop = 0;
  viewer.scrollLeft = 0;

  renderPage();

});

// =====================================
// ZOOM CONTROLS
// =====================================

function setZoom(value) {

  if (!pdf) {
    status("Open a PDF first.");
    return;
  }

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

  if (!pdf) return;

  zoom = 1;
  fitMode = "page";

  viewer.scrollTop = 0;
  viewer.scrollLeft = 0;

  renderPage();

});

$("fitWidthBtn")?.addEventListener("click", () => {

  if (!pdf) return;

  zoom = 1;
  fitMode = "width";

  viewer.scrollTop = 0;
  viewer.scrollLeft = 0;

  renderPage();

});

// =====================================
// TWO FINGER PINCH ZOOM
// =====================================

function touchDistance(touches) {

  return Math.hypot(
    touches[0].clientX - touches[1].clientX,
    touches[0].clientY - touches[1].clientY
  );

}

let pinchStart = 0;
let pinchZoom = 1;
let pinchCurrent = 1;
let pinchActive = false;

viewer?.addEventListener("touchstart", event => {

  if (event.touches.length === 2 && pdf) {

    pinchStart = touchDistance(event.touches);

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

viewer?.addEventListener("touchmove", event => {

  if (
    !pinchActive ||
    event.touches.length !== 2 ||
    !pinchStart
  ) {
    return;
  }

  event.preventDefault();

  pinchCurrent = Math.max(
    MIN_ZOOM,
    Math.min(
      MAX_ZOOM,
      pinchZoom *
      touchDistance(event.touches) /
      pinchStart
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

viewer?.addEventListener("touchend", event => {

  if (
    pinchActive &&
    event.touches.length < 2
  ) {
    finishPinch();
  }

}, { passive: true });

viewer?.addEventListener(
  "touchcancel",
  finishPinch
);

// =====================================
// DOUBLE TAP ZOOM
// =====================================

let lastTap = 0;

viewer?.addEventListener("touchend", event => {

  if (
    event.changedTouches.length !== 1 ||
    pinchActive ||
    !pdf
  ) {
    return;
  }

  const now = Date.now();

  if (now - lastTap < 280) {

    setZoom(zoom > 1 ? 1 : 2);

  }

  lastTap = now;

}, { passive: true });

// =====================================
// PDF TEXT SEARCH
// =====================================

$("searchBtn")?.addEventListener("click", async () => {

  if (!pdf) {
    status("Open PDF first.");
    return;
  }

  query = (
    $("searchInput")?.value || ""
  ).trim().toLowerCase();

  if (!query) {
    status("Enter search text.");
    return;
  }

  const activePdf = pdf;

  matches = [];
  matchIndex = 0;

  $("searchBtn").disabled = true;

  status("Searching PDF...");

  try {

    for (
      let i = 1;
      i <= activePdf.numPages;
      i++
    ) {

      if (activePdf !== pdf) return;

      const page = await activePdf.getPage(i);

      const content = await page.getTextContent();

      const found = content.items.some(item =>
        item.str?.toLowerCase().includes(query)
      );

      if (found) {
        matches.push(i);
      }

      page.cleanup();

    }

    if (!matches.length) {

      $("searchStatus").textContent =
        "No results found.";

      status("No matching text.");

      return;

    }

    await showMatch();

  } catch (error) {

    errorMessage(error);

  } finally {

    $("searchBtn").disabled = false;

  }

});

async function showMatch() {

  if (!matches.length) return;

  pageNumber = matches[matchIndex];

  await renderPage();

  $("searchStatus").textContent =
    `Match ${matchIndex + 1} of ${matches.length}`;

}

$("nextMatchBtn")?.addEventListener("click", async () => {

  if (!matches.length) return;

  matchIndex =
    (matchIndex + 1) % matches.length;

  await showMatch();

});

$("previousMatchBtn")?.addEventListener("click", async () => {

  if (!matches.length) return;

  matchIndex =
    (matchIndex - 1 + matches.length) %
    matches.length;

  await showMatch();

});

// =====================================
// DOWNLOAD PDF
// =====================================

$("downloadBtn")?.addEventListener("click", () => {

  if (!file) {
    status("Open a PDF first.");
    return;
  }

  const url = URL.createObjectURL(file);

  const link = document.createElement("a");

  link.href = url;
  link.download = file.name;

  document.body.appendChild(link);

  link.click();

  link.remove();

  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 5000);

});

// =====================================
// OPTIONAL CAD FILE SELECT
// =====================================

$("openCADBtn")?.addEventListener("click", () => {
  $("cadFileInput")?.click();
});

$("cadFileInput")?.addEventListener("change", event => {

  const selected = event.target.files?.[0];

  if (!selected) return;

  const cadSection = $("cadViewerSection");

  if (cadSection) {

    viewer.hidden = true;
    cadSection.hidden = false;

    $("cadStatus").textContent =
      `${selected.name} selected. CAD rendering engine is required to display this file.`;

  }

  event.target.value = "";

});

// =====================================
// SCREEN RESIZE
// =====================================

window.addEventListener("resize", () => {

  if (!pdf) return;

  clearTimeout(resizeTimer);

  resizeTimer = setTimeout(() => {

    renderPage();

  }, 300);

});

// =====================================
// INITIALIZE
// =====================================

status("PDF MASTER PRO Ready");

console.log(
  "PDF MASTER PRO initialized successfully."
);
