
const $ = id => document.getElementById(id);

const buttons = [
  "openBtn",
  "openCADBtn",
  "searchBtn",
  "previousMatchBtn",
  "nextMatchBtn",
  "prevBtn",
  "nextBtn",
  "fitCADBtn"
];

buttons.forEach(id => {
  const button = $(id);

  if (!button) {
    console.error("Missing button:", id);
    return;
  }

  button.addEventListener("click", () => {
    console.log("Button working:", id);
    alert(id + " button is working!");
  });
});

console.log("PDF MASTER PRO button test loaded.");

import * as pdfjsLib from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

import { searchPDF } from "./search.js";
import { highlightSearchText } from "./search-highlight.js";
import { setupPinchZoom } from "./zoom.js";

import "./style.css";
import "./search-highlight.css";

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

const $ = id => document.getElementById(id);

const required = [
  "openBtn", "fileInput", "openCADBtn", "cadFileInput",
  "pdfViewer", "cadViewerSection", "viewer",
  "pdfCanvas", "highlightLayer", "pageStatus",
  "searchInput", "searchBtn", "previousMatchBtn",
  "nextMatchBtn", "previousMatchBtn", "searchStatus",
  "prevBtn", "nextBtn", "cadCanvas", "cadStatus",
  "cadFileName", "fitCADBtn"
];

const missing = required.filter(id => !$(id));

if (missing.length) {
  throw new Error("Missing HTML elements: " + missing.join(", "));
}

const canvas = $("pdfCanvas");
const ctx = canvas.getContext("2d");
const viewer = $("viewer");
const highlightLayer = $("highlightLayer");

let pdfDoc = null;
let cadViewer = null;
let currentMode = "none";
let currentPage = 1;
let zoom = 1;
let renderTask = null;
let renderVersion = 0;
let searchResults = [];
let searchIndex = 0;
let searchQuery = "";
let cadLoading = false;

function status(message) {
  $("pageStatus").textContent = message;
}

function reportError(error) {
  console.error("PDF MASTER PRO:", error);
  alert(error?.message || "Something went wrong.");
}

// PINCH ZOOM

const pinchZoom = setupPinchZoom(
  viewer,
  canvas,
  value => {
    if (currentMode !== "pdf") return;

    zoom = value;
    renderPage().catch(reportError);
  }
);

// OPEN PDF

async function openPDF(file) {
  if (!file || file.type !== "application/pdf" &&
      !file.name.toLowerCase().endsWith(".pdf")) {
    throw new Error("Please select a PDF file.");
  }

  status("Opening PDF...");

  const data = new Uint8Array(await file.arrayBuffer());

  const newDoc = await pdfjsLib.getDocument({
    data,
    useSystemFonts: true
  }).promise;

  if (renderTask) {
    renderTask.cancel();
    renderTask = null;
  }

  if (pdfDoc) {
    await pdfDoc.destroy();
  }

  pdfDoc = newDoc;
  currentPage = 1;
  zoom = 1;
  searchResults = [];
  searchIndex = 0;
  searchQuery = "";

  pinchZoom.setZoom(1);

  $("searchInput").value = "";
  $("searchStatus").textContent = "";
  highlightLayer.replaceChildren();

  $("pdfViewer").hidden = false;
  $("cadViewerSection").hidden = true;

  currentMode = "pdf";

  await renderPage();
}

// RENDER PDF

async function renderPage() {
  if (!pdfDoc || currentMode !== "pdf") return;

  const version = ++renderVersion;

  if (renderTask) {
    renderTask.cancel();
    renderTask = null;
  }

  const page = await pdfDoc.getPage(currentPage);

  if (version !== renderVersion) return;

  const baseViewport = page.getViewport({ scale: 1 });

  const availableWidth = Math.max(
    200,
    viewer.clientWidth - 30
  );

  const fitScale = Math.min(
    1,
    availableWidth / baseViewport.width
  );

  const scale = fitScale * zoom;
  const viewport = page.getViewport({ scale });

  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  canvas.width = Math.floor(viewport.width * dpr);
  canvas.height = Math.floor(viewport.height * dpr);

  canvas.style.width = viewport.width + "px";
  canvas.style.height = viewport.height + "px";

  highlightLayer.style.width = viewport.width + "px";
  highlightLayer.style.height = viewport.height + "px";

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const task = page.render({
    canvasContext: ctx,
    viewport
  });

  renderTask = task;

  try {
    await task.promise;
  } catch (error) {
    if (error.name === "RenderingCancelledException") return;
    throw error;
  }

  if (version !== renderVersion) return;

  renderTask = null;

  status(`Page ${currentPage} / ${pdfDoc.numPages}`);

  await drawHighlights(scale);
}

// SEARCH HIGHLIGHTS

async function drawHighlights(scale) {
  highlightLayer.replaceChildren();

  if (!searchQuery || !searchResults.length) return;

  const matches = await highlightSearchText(
    pdfDoc,
    currentPage,
    searchQuery,
    scale
  );

  matches.forEach(match => {
    const el = document.createElement("div");

    el.className = "search-highlight";
    el.style.left = match.x + "px";
    el.style.top =
      (canvas.clientHeight - match.y - match.height) + "px";
    el.style.width = match.width + "px";
    el.style.height = match.height + "px";

    highlightLayer.appendChild(el);
  });
}

// PAGE NAVIGATION

async function goToPage(number) {
  if (!pdfDoc || currentMode !== "pdf") return;

  currentPage = Math.max(
    1,
    Math.min(pdfDoc.numPages, number)
  );

  await renderPage();
}

// PDF FILE BUTTON

$("openBtn").addEventListener("click", () => {
  $("fileInput").click();
});

$("fileInput").addEventListener("change", async event => {
  const file = event.target.files?.[0];

  if (!file) return;

  try {
    await openPDF(file);
  } catch (error) {
    reportError(error);
    status("PDF opening failed.");
  } finally {
    event.target.value = "";
  }
});

// PAGE BUTTONS

$("nextBtn").addEventListener("click", () => {
  goToPage(currentPage + 1).catch(reportError);
});

$("prevBtn").addEventListener("click", () => {
  goToPage(currentPage - 1).catch(reportError);
});

// SEARCH

async function runSearch() {
  if (!pdfDoc || currentMode !== "pdf") {
    alert("Open a PDF first.");
    return;
  }

  const query = $("searchInput").value.trim();

  if (!query) {
    alert("Enter text to search.");
    return;
  }

  $("searchBtn").disabled = true;
  $("searchStatus").textContent = "Searching...";

  try {
    searchQuery = query;
    searchResults = await searchPDF(pdfDoc, query);
    searchIndex = 0;

    if (!searchResults.length) {
      highlightLayer.replaceChildren();
      $("searchStatus").textContent = "No results found.";
      return;
    }

    await showSearchResult();

  } catch (error) {
    reportError(error);
    $("searchStatus").textContent = "Search failed.";
  } finally {
    $("searchBtn").disabled = false;
  }
}

async function showSearchResult() {
  const result = searchResults[searchIndex];

  await goToPage(result.page);

  $("searchStatus").textContent =
    `Match ${searchIndex + 1} of ${searchResults.length} | Page ${result.page}`;
}

$("searchBtn").addEventListener("click", runSearch);

$("searchInput").addEventListener("keydown", event => {
  if (event.key === "Enter") runSearch();
});

$("nextMatchBtn").addEventListener("click", async () => {
  if (!searchResults.length) return;

  searchIndex = (searchIndex + 1) % searchResults.length;

  try {
    await showSearchResult();
  } catch (error) {
    reportError(error);
  }
});

$("previousMatchBtn").addEventListener("click", async () => {
  if (!searchResults.length) return;

  searchIndex =
    (searchIndex - 1 + searchResults.length) %
    searchResults.length;

  try {
    await showSearchResult();
  } catch (error) {
    reportError(error);
  }
});

// CAD VIEWER - LOAD ONLY WHEN NEEDED

async function openCAD(file) {
  if (!file) return;

  const ext = file.name.split(".").pop().toLowerCase();

  if (!["dwg", "dxf"].includes(ext)) {
    throw new Error("Select a DWG or DXF file.");
  }

  if (cadLoading) return;

  cadLoading = true;

  try {
    $("cadStatus").textContent = "Loading CAD Viewer...";

    const [{ CadViewer }, { dwgConverter }] =
      await Promise.all([
        import("@cadview/core"),
        import("@cadview/dwg")
      ]);

    if (!cadViewer) {
      cadViewer = new CadViewer($("cadCanvas"), {
        theme: "dark",
        initialTool: "pan",
        formatConverters: [dwgConverter]
      });
    }

    $("pdfViewer").hidden = true;
    $("cadViewerSection").hidden = false;

    currentMode = "cad";

    $("cadFileName").textContent = file.name;

    $("cadStatus").textContent = "Opening drawing...";

    await cadViewer.loadFile(file);
    cadViewer.fitToView();

    $("cadStatus").textContent = "CAD drawing opened.";
    status("CAD Viewer");

  } finally {
    cadLoading = false;
  }
}

$("openCADBtn").addEventListener("click", () => {
  $("cadFileInput").click();
});

$("cadFileInput").addEventListener("change", async event => {
  const file = event.target.files?.[0];

  if (!file) return;

  try {
    await openCAD(file);
  } catch (error) {
    $("cadStatus").textContent = error.message;
    reportError(error);
  } finally {
    event.target.value = "";
  }
});

$("fitCADBtn").addEventListener("click", () => {
  if (cadViewer && currentMode === "cad") {
    try {
      cadViewer.fitToView();
    } catch (error) {
      reportError(error);
    }
  }
});

// RESIZE

let resizeTimer;

window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);

  resizeTimer = setTimeout(() => {
    if (currentMode === "pdf") {
      renderPage().catch(reportError);
    }
  }, 200);
});

// GLOBAL ERROR DISPLAY

window.addEventListener("unhandledrejection", event => {
  console.error(event.reason);
});

console.log("PDF MASTER PRO initialized successfully.");
status("Ready - Open a PDF");
