
import * as pdfjsLib from "pdfjs-dist";
import worker from "pdfjs-dist/build/pdf.worker.min.mjs?url";

import { searchPDF } from "./search.js";
import { highlightSearchText } from "./search-highlight.js";

import { CadViewer } from "@cadview/core";
import { dwgConverter } from "@cadview/dwg";

import "./style.css";
import "./search-highlight.css";

pdfjsLib.GlobalWorkerOptions.workerSrc = worker;

const $ = id => document.getElementById(id);

const canvas = $("pdfCanvas");
const ctx = canvas.getContext("2d");
const highlightLayer = $("highlightLayer");

let pdfDoc = null;
let cadViewer = null;
let currentPage = 1;
let zoom = 1;
let renderTask = null;
let renderVersion = 0;
let searchResults = [];
let searchIndex = 0;
let searchQuery = "";

let currentMode = "none";

// PDF VIEWER

async function openPDF(file) {
  const data = new Uint8Array(await file.arrayBuffer());

  const newPDF = await pdfjsLib.getDocument({
    data,
    useSystemFonts: true
  }).promise;

  if (pdfDoc) {
    await pdfDoc.destroy();
  }

  pdfDoc = newPDF;
  currentPage = 1;
  zoom = 1;
  searchResults = [];
  searchQuery = "";

  $("pdfViewer").hidden = false;
  $("cadViewerSection").hidden = true;

  currentMode = "pdf";

  $("searchStatus").textContent = "";
  $("pageStatus").textContent = "Loading PDF...";

  await renderPage();
}

async function renderPage() {
  if (!pdfDoc || currentMode !== "pdf") return;

  const version = ++renderVersion;

  if (renderTask) {
    renderTask.cancel();
    renderTask = null;
  }

  const page = await pdfDoc.getPage(currentPage);

  if (version !== renderVersion) return;

  const viewport = page.getViewport({ scale: zoom });

  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  canvas.width = Math.floor(viewport.width * dpr);
  canvas.height = Math.floor(viewport.height * dpr);

  canvas.style.width = viewport.width + "px";
  canvas.style.height = viewport.height + "px";

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const task = page.render({
    canvasContext: ctx,
    viewport
  });

  renderTask = task;

  try {
    await task.promise;
  } catch (error) {
    if (error.name !== "RenderingCancelledException") {
      throw error;
    }
    return;
  }

  if (version !== renderVersion) return;

  renderTask = null;

  $("pageStatus").textContent =
    `Page ${currentPage} / ${pdfDoc.numPages}`;

  await drawHighlights();
}

async function drawHighlights() {
  highlightLayer.replaceChildren();

  if (!searchQuery || !searchResults.length) return;

  const matches = await highlightSearchText(
    pdfDoc,
    currentPage,
    searchQuery,
    zoom
  );

  matches.forEach(match => {
    const element = document.createElement("div");

    element.className = "search-highlight";
    element.style.left = match.x + "px";
    element.style.top =
      (canvas.clientHeight - match.y - match.height) + "px";
    element.style.width = match.width + "px";
    element.style.height = match.height + "px";

    highlightLayer.appendChild(element);
  });
}

async function goToPage(number) {
  if (!pdfDoc) return;

  currentPage = Math.max(
    1,
    Math.min(pdfDoc.numPages, number)
  );

  await renderPage();
}

// CAD VIEWER

function initializeCAD() {
  if (cadViewer) return;

  const cadCanvas = $("cadCanvas");

  cadViewer = new CadViewer(cadCanvas, {
    theme: "dark",
    initialTool: "pan",
    formatConverters: [dwgConverter]
  });
}

async function openCAD(file) {
  const extension = file.name.split(".").pop().toLowerCase();

  if (!["dwg", "dxf"].includes(extension)) {
    throw new Error("Please select a DWG or DXF file.");
  }

  $("pdfViewer").hidden = true;
  $("cadViewerSection").hidden = false;

  currentMode = "cad";

  $("cadFileName").textContent = file.name;
  $("cadStatus").textContent = "Opening CAD drawing...";

  initializeCAD();

  await cadViewer.loadFile(file);

  cadViewer.fitToView();

  $("cadStatus").textContent =
    "CAD drawing opened successfully.";

  $("pageStatus").textContent = "CAD Viewer";
}

$("fitCADBtn").onclick = () => {
  if (cadViewer && currentMode === "cad") {
    cadViewer.fitToView();
  }
};

// FILE SELECTION

$("openBtn").onclick = () => $("fileInput").click();

$("openCADBtn").onclick = () => $("cadFileInput").click();

$("fileInput").onchange = async event => {
  const file = event.target.files[0];
  if (!file) return;

  try {
    await openPDF(file);
  } catch (error) {
    console.error(error);
    alert("PDF could not be opened: " + error.message);
  }

  event.target.value = "";
};

$("cadFileInput").onchange = async event => {
  const file = event.target.files[0];
  if (!file) return;

  try {
    await openCAD(file);
  } catch (error) {
    console.error(error);

    $("cadStatus").textContent =
      "CAD Error: " + error.message;

    alert("CAD file could not be opened: " + error.message);
  }

  event.target.value = "";
};

// PDF ZOOM

$("zoomInBtn").onclick = () => {
  if (currentMode !== "pdf") return;

  zoom = Math.min(zoom * 1.2, 4);
  renderPage().catch(console.error);
};

$("zoomOutBtn").onclick = () => {
  if (currentMode !== "pdf") return;

  zoom = Math.max(zoom / 1.2, 0.35);
  renderPage().catch(console.error);
};

// PDF NAVIGATION

$("nextBtn").onclick = () => {
  if (currentMode === "pdf") {
    goToPage(currentPage + 1).catch(console.error);
  }
};

$("prevBtn").onclick = () => {
  if (currentMode === "pdf") {
    goToPage(currentPage - 1).catch(console.error);
  }
};

// PDF SEARCH

async function runSearch() {
  if (!pdfDoc || currentMode !== "pdf") {
    alert("Please open a PDF first.");
    return;
  }

  searchQuery = $("searchInput").value.trim();

  if (!searchQuery) return;

  $("searchBtn").disabled = true;
  $("searchStatus").textContent = "Searching...";

  try {
    searchResults = await searchPDF(pdfDoc, searchQuery);
    searchIndex = 0;

    if (!searchResults.length) {
      highlightLayer.replaceChildren();
      $("searchStatus").textContent = "No results found.";
      return;
    }

    await showSearchResult();

  } catch (error) {
    console.error(error);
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

$("searchBtn").onclick = runSearch;

$("searchInput").addEventListener("keydown", event => {
  if (event.key === "Enter") runSearch();
});

$("nextMatchBtn").onclick = async () => {
  if (!searchResults.length || currentMode !== "pdf") return;

  searchIndex = (searchIndex + 1) % searchResults.length;

  await showSearchResult();
};

$("previousMatchBtn").onclick = async () => {
  if (!searchResults.length || currentMode !== "pdf") return;

  searchIndex =
    (searchIndex - 1 + searchResults.length) %
    searchResults.length;

  await showSearchResult();
};

console.log("PDF MASTER PRO initialized.");

alert("PDF MASTER PRO JavaScript is running!");
