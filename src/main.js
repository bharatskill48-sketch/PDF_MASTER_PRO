
import * as pdfjsLib from "pdfjs-dist";
import { getFileType, formatFileSize } from "./file-validator.js";

// ========================================
// PDF MASTER PRO - ULTRA HD ENGINE
// ========================================

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url
).toString();

const CONFIG = {
  MIN_ZOOM: 0.35,
  MAX_ZOOM: 8,
  ZOOM_STEP: 0.25,

  // Ultra HD limits for Android/mobile stability
  MAX_PIXELS: 16000000,
  MAX_DIMENSION: 6144,
  MAX_DEVICE_SCALE: 2.5,

  BACKGROUND: "#ffffff"
};

// ========================================
// DOM ELEMENTS
// ========================================

const $ = (id) => document.getElementById(id);

const fileInput = $("file-input");
const openButton = $("btn-open-file");
const viewer = $("viewer-container");
const pdfCanvas = $("pdf-canvas");
const loading = $("loading");

const pageInfo = $("page-info");
const prevButton = $("btn-prev");
const nextButton = $("btn-next");

const zoomInButton = $("btn-zoom-in");
const zoomOutButton = $("btn-zoom-out");
const zoomLabel = $("zoom-level");

const themeButton = $("btn-theme");
const fileNameLabel = $("file-name");
const fileSizeLabel = $("file-size");
const navBar = $("nav-bar");
const fullscreenButton = $("btn-fullscreen");

if (!viewer || !pdfCanvas || !fileInput) {
  throw new Error(
    "PDF MASTER PRO: Required HTML elements are missing."
  );
}

const ctx = pdfCanvas.getContext("2d", {
  alpha: false
});

// ========================================
// APPLICATION STATE
// ========================================

let pdfDocument = null;
let currentFile = null;
let currentPage = 1;
let zoom = 1;

let renderTask = null;
let renderVersion = 0;
let loadingTask = null;

let cadCanvas = null;
let cadModule = null;

let isPinching = false;
let pinchStartDistance = 0;
let pinchStartZoom = 1;
let pointers = new Map();

let resizeTimer = null;

// ========================================
// UI HELPERS
// ========================================

function showLoading(message = "Loading PDF...") {
  if (!loading) return;

  loading.textContent = message;
  loading.style.display = "block";
}

function hideLoading() {
  if (loading) {
    loading.style.display = "none";
  }
}

function showError(message) {
  hideLoading();
  alert(message);
}

function updateZoomLabel() {
  if (zoomLabel) {
    zoomLabel.textContent =
      `${Math.round(zoom * 100)}%`;
  }
}

function updatePageInfo() {
  if (pageInfo && pdfDocument) {
    pageInfo.textContent =
      `${currentPage} / ${pdfDocument.numPages}`;
  }

  if (prevButton) {
    prevButton.disabled = currentPage <= 1;
  }

  if (nextButton && pdfDocument) {
    nextButton.disabled =
      currentPage >= pdfDocument.numPages;
  }
}

function updateFileInfo(file) {
  if (fileNameLabel) {
    fileNameLabel.textContent = file.name;
  }

  if (fileSizeLabel) {
    fileSizeLabel.textContent =
      formatFileSize(file.size);
  }
}

// ========================================
// CANVAS MANAGEMENT
// ========================================

function clearCanvas() {
  pdfCanvas.width = 1;
  pdfCanvas.height = 1;
  pdfCanvas.style.width = "100%";
  pdfCanvas.style.height = "auto";
}

function showPDFCanvas() {
  pdfCanvas.style.display = "block";

  if (cadCanvas) {
    cadCanvas.style.display = "none";
  }
}

function createCADCanvas() {
  if (cadCanvas) return cadCanvas;

  cadCanvas = document.createElement("canvas");
  cadCanvas.id = "cad-canvas";

  cadCanvas.style.width = "100%";
  cadCanvas.style.height = "100%";
  cadCanvas.style.display = "none";

  viewer.appendChild(cadCanvas);

  return cadCanvas;
}

// ========================================
// CANCEL OLD RENDER
// ========================================

function cancelCurrentRender() {
  renderVersion++;

  if (renderTask) {
    try {
      renderTask.cancel();
    } catch (error) {
      // Previous rendering may already be completed.
    }

    renderTask = null;
  }
}

// ========================================
// ULTRA HD RENDER SCALE
// ========================================

function calculateOutputScale(viewport) {
  const deviceScale = Math.min(
    window.devicePixelRatio || 1,
    CONFIG.MAX_DEVICE_SCALE
  );

  const pixelLimit = Math.sqrt(
    CONFIG.MAX_PIXELS /
    (viewport.width * viewport.height)
  );

  const widthLimit =
    CONFIG.MAX_DIMENSION / viewport.width;

  const heightLimit =
    CONFIG.MAX_DIMENSION / viewport.height;

  return Math.max(
    0.1,
    Math.min(
      deviceScale,
      pixelLimit,
      widthLimit,
      heightLimit
    )
  );
}

// ========================================
// PDF PAGE RENDERING
// ========================================

async function renderPage() {
  if (!pdfDocument) return;

  cancelCurrentRender();

  const thisRender = renderVersion;
  const pageNumber = currentPage;

  try {
    const page = await pdfDocument.getPage(pageNumber);

    if (thisRender !== renderVersion) return;

    const baseViewport = page.getViewport({
      scale: 1
    });

    const availableWidth =
      Math.max(200, viewer.clientWidth - 24);

    // Fit first page to screen without stretching unnecessarily.
    if (zoom === 0) {
      zoom = Math.min(
        1.5,
        availableWidth / baseViewport.width
      );
    }

    const viewport = page.getViewport({
      scale: zoom
    });

    const outputScale =
      calculateOutputScale(viewport);

    const pixelWidth = Math.max(
      1,
      Math.floor(viewport.width * outputScale)
    );

    const pixelHeight = Math.max(
      1,
      Math.floor(viewport.height * outputScale)
    );

    // Set actual high-resolution canvas size.
    pdfCanvas.width = pixelWidth;
    pdfCanvas.height = pixelHeight;

    // CSS size remains the logical PDF size.
    pdfCanvas.style.width =
      `${viewport.width}px`;

    pdfCanvas.style.height =
      `${viewport.height}px`;

    pdfCanvas.style.maxWidth = "none";
    pdfCanvas.style.display = "block";

    const renderContext = {
      canvasContext: ctx,
      viewport,
      transform: [
        outputScale, 0,
        0, outputScale,
        0, 0
      ],
      background: CONFIG.BACKGROUND
    };

    renderTask = page.render(renderContext);

    await renderTask.promise;

    if (thisRender !== renderVersion) return;

    renderTask = null;

    updatePageInfo();
    updateZoomLabel();

    hideLoading();

    // Prepare the next page's data in the background.
    if (pageNumber < pdfDocument.numPages) {
      prepareNextPage(pageNumber + 1);
    }

  } catch (error) {
    if (error?.name === "RenderingCancelledException") {
      return;
    }

    console.error("PDF rendering error:", error);
    hideLoading();

    showError(
      "এই PDF পেজটি Render করা যায়নি। অন্য PDF দিয়ে পরীক্ষা করুন।"
    );
  }
}

// ========================================
// NEXT PAGE PREPARATION
// ========================================

function prepareNextPage(pageNumber) {
  if (!pdfDocument) return;

  const prepare = () => {
    if (!pdfDocument) return;

    pdfDocument.getPage(pageNumber).catch((error) => {
      console.warn("Page preparation:", error);
    });
  };

  if ("requestIdleCallback" in window) {
    requestIdleCallback(prepare, {
      timeout: 1200
    });
  } else {
    setTimeout(prepare, 300);
  }
}

// ========================================
// OPEN PDF
// ========================================

async function openPDF(file) {
  if (!file) return;

  try {
    showLoading("Opening PDF...");

    cancelCurrentRender();

    if (loadingTask) {
      try {
        await loadingTask.destroy();
      } catch (error) {
        // Ignore previous loading task cleanup errors.
      }

      loadingTask = null;
    }

    if (pdfDocument) {
      try {
        await pdfDocument.destroy();
      } catch (error) {
        // Ignore previous document cleanup errors.
      }

      pdfDocument = null;
    }

    currentFile = file;
    currentPage = 1;
    zoom = 0;

    showPDFCanvas();
    clearCanvas();

    updateFileInfo(file);

    const bytes = await file.arrayBuffer();

    const data = new Uint8Array(bytes);

    loadingTask = pdfjsLib.getDocument({
      data,
      useSystemFonts: true,
      isEvalSupported: false,
      stopAtErrors: false
    });

    pdfDocument = await loadingTask.promise;

    if (!pdfDocument.numPages) {
      throw new Error("PDF has no pages.");
    }

    if (navBar) {
      navBar.style.display = "flex";
    }

    updatePageInfo();

    showLoading("Rendering first page...");

    await renderPage();

  } catch (error) {
    console.error("PDF open error:", error);

    showError(
      "PDF খোলা যাচ্ছে না। ফাইলটি Password Protected, Corrupted অথবা Unsupported হতে পারে।"
    );
  }
}

// ========================================
// OPEN FILE BUTTON
// ========================================

if (openButton) {
  openButton.addEventListener("click", () => {
    fileInput.click();
  });
}

fileInput.addEventListener("change", async (event) => {
  const file = event.target.files?.[0];

  if (!file) return;

  const type = getFileType(file);

  if (type === "pdf") {
    await openPDF(file);
  } else if (type === "cad") {
    await openCAD(file);
  } else {
    showError(
      "এই ফাইল ফরম্যাটটি বর্তমানে সমর্থিত নয়।"
    );
  }

  // Allows selecting the same file again.
  fileInput.value = "";
});

// ========================================
// PAGE NAVIGATION
// ========================================

async function goToPage(pageNumber) {
  if (!pdfDocument) return;

  const target = Math.max(
    1,
    Math.min(pdfDocument.numPages, pageNumber)
  );

  if (target === currentPage) return;

  currentPage = target;

  showLoading("Loading page...");

  await renderPage();

  viewer.scrollTop = 0;
  viewer.scrollLeft = 0;
}

if (prevButton) {
  prevButton.addEventListener("click", () => {
    goToPage(currentPage - 1);
  });
}

if (nextButton) {
  nextButton.addEventListener("click", () => {
    goToPage(currentPage + 1);
  });
}

// ========================================
// ZOOM WITH POSITION PRESERVATION
// ========================================

function zoomAt(newZoom, centerX, centerY) {
  if (!pdfDocument) return;

  const oldZoom = zoom;

  const nextZoom = Math.max(
    CONFIG.MIN_ZOOM,
    Math.min(CONFIG.MAX_ZOOM, newZoom)
  );

  if (Math.abs(nextZoom - oldZoom) < 0.001) {
    return;
  }

  const oldScrollLeft = viewer.scrollLeft;
  const oldScrollTop = viewer.scrollTop;

  const x = centerX ?? viewer.clientWidth / 2;
  const y = centerY ?? viewer.clientHeight / 2;

  const contentX = oldScrollLeft + x;
  const contentY = oldScrollTop + y;

  const ratio = nextZoom / oldZoom;

  zoom = nextZoom;

  updateZoomLabel();

  showLoading("Improving image quality...");

  renderPage().then(() => {
    viewer.scrollLeft =
      contentX * ratio - x;

    viewer.scrollTop =
      contentY * ratio - y;
  });
}

if (zoomInButton) {
  zoomInButton.addEventListener("click", () => {
    zoomAt(zoom + CONFIG.ZOOM_STEP);
  });
}

if (zoomOutButton) {
  zoomOutButton.addEventListener("click", () => {
    zoomAt(zoom - CONFIG.ZOOM_STEP);
  });
}

// ========================================
// MOUSE WHEEL ZOOM
// ========================================

viewer.addEventListener("wheel", (event) => {
  if (!pdfDocument || !event.ctrlKey) return;

  event.preventDefault();

  const rect = viewer.getBoundingClientRect();

  const centerX = event.clientX - rect.left;
  const centerY = event.clientY - rect.top;

  const factor = event.deltaY < 0 ? 1.12 : 0.89;

  zoomAt(
    zoom * factor,
    centerX,
    centerY
  );
}, { passive: false });

// ========================================
// TWO-FINGER PINCH ZOOM
// ========================================

function getPointerDistance() {
  const points = [...pointers.values()];

  if (points.length < 2) return 0;

  const dx = points[0].x - points[1].x;
  const dy = points[0].y - points[1].y;

  return Math.sqrt(dx * dx + dy * dy);
}

function getPointerCenter() {
  const points = [...pointers.values()];

  if (points.length < 2) {
    return {
      x: viewer.clientWidth / 2,
      y: viewer.clientHeight / 2
    };
  }

  const rect = viewer.getBoundingClientRect();

  return {
    x: (
      points[0].x + points[1].x
    ) / 2 - rect.left,

    y: (
      points[0].y + points[1].y
    ) / 2 - rect.top
  };
}

viewer.addEventListener("pointerdown", (event) => {
  pointers.set(event.pointerId, {
    x: event.clientX,
    y: event.clientY
  });

  if (pointers.size === 2 && pdfDocument) {
    isPinching = true;
    pinchStartDistance = getPointerDistance();
    pinchStartZoom = zoom;
  }
});

viewer.addEventListener("pointermove", (event) => {
  if (!pointers.has(event.pointerId)) return;

  pointers.set(event.pointerId, {
    x: event.clientX,
    y: event.clientY
  });

  if (
    !isPinching ||
    pointers.size !== 2 ||
    !pdfDocument
  ) {
    return;
  }

  const distance = getPointerDistance();

  if (!pinchStartDistance) return;

  const factor = distance / pinchStartDistance;

  const previewZoom = Math.max(
    CONFIG.MIN_ZOOM,
    Math.min(
      CONFIG.MAX_ZOOM,
      pinchStartZoom * factor
    )
  );

  const previewRatio = previewZoom / zoom;

  pdfCanvas.style.transform =
    `scale(${previewRatio})`;

  pdfCanvas.style.transformOrigin = "center center";

  if (zoomLabel) {
    zoomLabel.textContent =
      `${Math.round(previewZoom * 100)}%`;
  }
});

function finishPinch(event) {
  pointers.delete(event.pointerId);

  if (isPinching && pointers.size < 2) {
    isPinching = false;

    const distance = getPointerDistance();

    const finalZoom = Math.max(
      CONFIG.MIN_ZOOM,
      Math.min(
        CONFIG.MAX_ZOOM,
        zoom
      )
    );

    pdfCanvas.style.transform = "none";
    pdfCanvas.style.transformOrigin = "center center";

    if (distance === 0) {
      renderPage();
    } else {
      const factor = pinchStartZoom / zoom;

      zoom = Math.max(
        CONFIG.MIN_ZOOM,
        Math.min(
          CONFIG.MAX_ZOOM,
          pinchStartZoom * factor
        )
      );

      renderPage();
    }

    updateZoomLabel();
  }
}

viewer.addEventListener("pointerup", finishPinch);
viewer.addEventListener("pointercancel", finishPinch);
viewer.addEventListener("pointerleave", (event) => {
  if (event.buttons === 0) {
    finishPinch(event);
  }
});

// ========================================
// KEYBOARD SHORTCUTS
// ========================================

document.addEventListener("keydown", (event) => {
  if (!pdfDocument) return;

  const tag = document.activeElement?.tagName;

  if (
    tag === "INPUT" ||
    tag === "TEXTAREA"
  ) {
    return;
  }

  if (event.key === "ArrowRight") {
    goToPage(currentPage + 1);
  }

  if (event.key === "ArrowLeft") {
    goToPage(currentPage - 1);
  }

  if (event.key === "+" || event.key === "=") {
    zoomAt(zoom + CONFIG.ZOOM_STEP);
  }

  if (event.key === "-") {
    zoomAt(zoom - CONFIG.ZOOM_STEP);
  }
});

// ========================================
// THEME SWITCH
// ========================================

if (themeButton) {
  themeButton.addEventListener("click", () => {
    document.body.classList.toggle("dark-theme");

    document.documentElement.classList.toggle(
      "dark-theme"
    );
  });
}

// ========================================
// FULLSCREEN
// ========================================

if (fullscreenButton) {
  fullscreenButton.addEventListener("click", async () => {
    try {
      if (!document.fullscreenElement) {
        await viewer.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch (error) {
      console.warn("Fullscreen unavailable:", error);
    }
  });
}

// ========================================
// CAD FILE SUPPORT
// ========================================

async function openCAD(file) {
  const extension = file.name
    .split(".")
    .pop()
    .toLowerCase();

  if (extension === "dwg") {
    showError(
      "DWG ফাইল খোলার জন্য এই প্রজেক্টে একটি কার্যকর DWG conversion engine সংযুক্ত করা প্রয়োজন।"
    );
    return;
  }

  if (extension !== "dxf") {
    showError("Unsupported CAD file.");
    return;
  }

  try {
    showLoading("Opening DXF drawing...");

    createCADCanvas();

    pdfCanvas.style.display = "none";
    cadCanvas.style.display = "block";

    if (!cadModule) {
      cadModule = await import("./cad-viewer.js");
    }

    if (typeof cadModule.initCadViewer !== "function") {
      throw new Error(
        "initCadViewer() is missing in cad-viewer.js"
      );
    }

    if (typeof cadModule.loadDXF !== "function") {
      throw new Error(
        "loadDXF() is missing in cad-viewer.js"
      );
    }

    await cadModule.initCadViewer();
    await cadModule.loadDXF(file);

    hideLoading();

  } catch (error) {
    console.error("CAD error:", error);

    showError(
      "DXF Drawing খোলা যায়নি। cad-viewer.js-এর export এবং CAD dependencies পরীক্ষা করুন।"
    );
  }
}

// ========================================
// SCREEN RESIZE
// ========================================

window.addEventListener("resize", () => {
  if (!pdfDocument) return;

  clearTimeout(resizeTimer);

  resizeTimer = setTimeout(() => {
    renderPage();
  }, 250);
});

// ========================================
// INITIAL STATE
// ========================================

updateZoomLabel();

if (navBar) {
  navBar.style.display = "none";
}

if (loading) {
  loading.style.display = "none";
}

console.log(
  "PDF MASTER PRO Ultra HD Engine initialized."
);
