
import * as pdfjsLib from "pdfjs-dist";
import worker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { searchPDF } from "./search.js";
import { highlightSearchText } from "./search-highlight.js";
import "./style.css";
import "./search-highlight.css";

pdfjsLib.GlobalWorkerOptions.workerSrc = worker;

const $ = id => document.getElementById(id);

const canvas = $("pdfCanvas");
const ctx = canvas.getContext("2d");
const highlightLayer = $("highlightLayer");

let pdfDoc = null;
let currentPage = 1;
let zoom = 1;
let renderTask = null;
let searchResults = [];
let searchIndex = 0;
let searchQuery = "";
let renderVersion = 0;

$("openBtn").onclick = () => $("fileInput").click();

$("fileInput").onchange = async event => {
  const file = event.target.files[0];
  if (!file) return;

  try {
    const data = new Uint8Array(await file.arrayBuffer());

    const newPDF = await pdfjsLib.getDocument({
      data,
      useSystemFonts: true
    }).promise;

    pdfDoc = newPDF;
    currentPage = 1;
    zoom = 1;
    searchResults = [];
    searchQuery = "";

    $("searchStatus").textContent = "";
    await renderPage();

  } catch (error) {
    console.error(error);
    alert("PDF could not be opened.");
  }
};

async function renderPage() {
  if (!pdfDoc) return;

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
      console.error(error);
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

  const currentMatch = searchResults[searchIndex];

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

async function goToPage(pageNumber) {
  if (!pdfDoc) return;

  currentPage = Math.max(
    1,
    Math.min(pdfDoc.numPages, pageNumber)
  );

  await renderPage();
}

$("zoomInBtn").onclick = () => {
  zoom = Math.min(zoom * 1.2, 4);
  renderPage();
};

$("zoomOutBtn").onclick = () => {
  zoom = Math.max(zoom / 1.2, 0.35);
  renderPage();
};

$("nextBtn").onclick = () => goToPage(currentPage + 1);
$("prevBtn").onclick = () => goToPage(currentPage - 1);

// SEARCH

async function runSearch() {
  if (!pdfDoc) {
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

  $("pageStatus").textContent =
    `Page ${currentPage} / ${pdfDoc.numPages}`;
}

$("searchBtn").onclick = runSearch;

$("searchInput").addEventListener("keydown", event => {
  if (event.key === "Enter") runSearch();
});

$("nextMatchBtn").onclick = async () => {
  if (!searchResults.length) return;

  searchIndex =
    (searchIndex + 1) % searchResults.length;

  await showSearchResult();
};

$("previousMatchBtn").onclick = async () => {
  if (!searchResults.length) return;

  searchIndex =
    (searchIndex - 1 + searchResults.length) %
    searchResults.length;

  await showSearchResult();
};

console.log("PDF MASTER PRO ready.");
