
import * as pdfjsLib from "pdfjs-dist";
import worker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { searchPDF } from "./search.js";
import "./style.css";

pdfjsLib.GlobalWorkerOptions.workerSrc = worker;

const $ = id => document.getElementById(id);

const fileInput = $("fileInput");
const canvas = $("pdfCanvas");
const ctx = canvas.getContext("2d");

let pdfDoc = null;
let currentPage = 1;
let zoom = 1;
let renderTask = null;
let searchResults = [];
let searchIndex = 0;

$("openBtn").onclick = () => fileInput.click();

fileInput.onchange = async event => {
  const file = event.target.files[0];
  if (!file) return;

  if (
    file.type !== "application/pdf" &&
    !file.name.toLowerCase().endsWith(".pdf")
  ) {
    alert("Please select a PDF file.");
    return;
  }

  try {
    const data = new Uint8Array(await file.arrayBuffer());

    pdfDoc = await pdfjsLib.getDocument({
      data,
      useSystemFonts: true
    }).promise;

    currentPage = 1;
    zoom = 1;
    searchResults = [];

    await renderPage();
  } catch (error) {
    console.error(error);
    alert("PDF could not be opened.");
  }
};

async function renderPage() {
  if (!pdfDoc) return;

  if (renderTask) {
    renderTask.cancel();
    renderTask = null;
  }

  const page = await pdfDoc.getPage(currentPage);
  const viewport = page.getViewport({ scale: zoom });
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  canvas.width = Math.floor(viewport.width * dpr);
  canvas.height = Math.floor(viewport.height * dpr);

  canvas.style.width = viewport.width + "px";
  canvas.style.height = viewport.height + "px";

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  renderTask = page.render({
    canvasContext: ctx,
    viewport
  });

  try {
    await renderTask.promise;
  } catch (error) {
    if (error.name !== "RenderingCancelledException") {
      console.error(error);
    }
  }

  $("pageStatus").textContent =
    `Page ${currentPage} / ${pdfDoc.numPages}`;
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

$("nextBtn").onclick = () => {
  goToPage(currentPage + 1);
};

$("prevBtn").onclick = () => {
  goToPage(currentPage - 1);
};

// PDF TEXT SEARCH

async function runSearch() {
  if (!pdfDoc) {
    alert("Please open a PDF first.");
    return;
  }

  const query = $("searchInput").value.trim();

  if (!query) {
    alert("Enter text to search.");
    return;
  }

  $("searchBtn").disabled = true;
  $("searchBtn").textContent = "Searching...";

  try {
    searchResults = await searchPDF(pdfDoc, query);
    searchIndex = 0;

    if (!searchResults.length) {
      alert("No matching text found.");
      return;
    }

    await showSearchResult();
  } catch (error) {
    console.error(error);
    alert("Search failed.");
  } finally {
    $("searchBtn").disabled = false;
    $("searchBtn").textContent = "Search";
  }
}

async function showSearchResult() {
  const result = searchResults[searchIndex];

  await goToPage(result.page);

  $("pageStatus").textContent =
    `Page ${result.page} | Match ${searchIndex + 1}/${searchResults.length}`;
}

$("searchBtn").onclick = runSearch;

$("searchInput").addEventListener("keydown", event => {
  if (event.key === "Enter") {
    runSearch();
  }
});

// NEXT SEARCH RESULT

function nextSearchResult() {
  if (!searchResults.length) return;

  searchIndex =
    (searchIndex + 1) % searchResults.length;

  showSearchResult();
}

function previousSearchResult() {
  if (!searchResults.length) return;

  searchIndex =
    (searchIndex - 1 + searchResults.length) %
    searchResults.length;

  showSearchResult();
}

console.log("PDF MASTER PRO initialized.");
