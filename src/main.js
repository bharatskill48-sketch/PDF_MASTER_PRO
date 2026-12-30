
import * as pdfjsLib from 'pdfjs-dist';
import {
  getFileType,
  formatFileSize
} from './file-validator.js';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url
).toString();

const $ = id => document.getElementById(id);

const viewer = $('viewer-container');
const canvas = $('pdf-canvas');
const ctx = canvas.getContext('2d', { alpha: false });
const loading = $('loading');
const fileInput = $('file-input');
const textLayer = $('text-layer');

let pdfDoc = null;
let currentFile = null;
let pageNum = 1;
let zoom = 1;

let renderTask = null;
let renderId = 0;
let opening = false;

let pinch = null;
let pinchFrame = 0;

let textCache = new Map();
let searchResults = [];
let searchIndex = -1;
let searchToken = 0;

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 20;
const MAX_PIXELS = 16000000;
const MAX_DIMENSION = 8192;

let pageWrapper = null;
let renderCanvas = null;
let renderCtx = null;

function status(message, visible = true) {
  loading.textContent = message;
  loading.style.display = visible ? 'block' : 'none';
}

function updateUI() {
  $('zoom-level').textContent =
    Math.round(zoom * 100) + '%';

  $('page-info').textContent = pdfDoc
    ? `Page ${pageNum} / ${pdfDoc.numPages}`
    : 'Page 0 / 0';

  $('btn-prev').disabled = !pdfDoc || pageNum <= 1;
  $('btn-next').disabled = !pdfDoc || pageNum >= pdfDoc.numPages;

  $('btn-zoom-in').disabled = !pdfDoc || zoom >= MAX_ZOOM;
  $('btn-zoom-out').disabled = !pdfDoc || zoom <= MIN_ZOOM;

  $('btn-fit').disabled = !pdfDoc;
  $('btn-fit-width').disabled = !pdfDoc;
  $('btn-fullscreen').disabled = !pdfDoc;
}

function setupWrapper() {
  if (pageWrapper) return;

  pageWrapper = document.createElement('div');
  pageWrapper.id = 'pdf-page-wrapper';

  Object.assign(pageWrapper.style, {
    display: 'inline-block',
    position: 'relative',
    background: '#fff',
    lineHeight: '0',
    margin: '0 auto',
    boxShadow: '0 3px 18px #0008',
    flexShrink: '0',
    transformOrigin: 'top left'
  });

  canvas.style.display = 'block';
  canvas.style.maxWidth = 'none';

  textLayer.style.position = 'absolute';
  textLayer.style.left = '0';
  textLayer.style.top = '0';
  textLayer.style.width = '100%';
  textLayer.style.height = '100%';

  viewer.replaceChildren(pageWrapper);
  pageWrapper.append(canvas, textLayer);

  Object.assign(viewer.style, {
    overflow: 'auto',
    textAlign: 'center',
    touchAction: 'pan-x pan-y',
    overscrollBehavior: 'contain'
  });
}

function getAnchor(clientX, clientY) {
  const rect = pageWrapper.getBoundingClientRect();
  const viewerRect = viewer.getBoundingClientRect();

  return {
    x: Math.max(0, Math.min(
      1, (clientX - rect.left) / rect.width
    )),

    y: Math.max(0, Math.min(
      1, (clientY - rect.top) / rect.height
    )),

    screenX: clientX - viewerRect.left,
    screenY: clientY - viewerRect.top
  };
}

function restoreAnchor(anchor) {
  if (!anchor) return;

  requestAnimationFrame(() => {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;

    viewer.scrollLeft = Math.max(
      0, anchor.x * width - anchor.screenX
    );

    viewer.scrollTop = Math.max(
      0, anchor.y * height - anchor.screenY
    );
  });
}

/* =====================================
   DOUBLE BUFFER PDF RENDERING
===================================== */

async function renderPage(number, anchor = null) {
  if (!pdfDoc || opening) return;

  const id = ++renderId;
  const activePDF = pdfDoc;

  if (renderTask) {
    try {
      renderTask.cancel();
    } catch {}
    renderTask = null;
  }

  try {
    const page = await activePDF.getPage(number);

    if (id !== renderId || activePDF !== pdfDoc) return;

    const viewport = page.getViewport({ scale: zoom });

    const pixelRatio = Math.max(0.25, Math.min(
      window.devicePixelRatio || 1,
      3,
      Math.sqrt(
        MAX_PIXELS / (viewport.width * viewport.height)
      ),
      MAX_DIMENSION / viewport.width,
      MAX_DIMENSION / viewport.height
    ));

    const width = Math.max(
      1, Math.floor(viewport.width * pixelRatio)
    );

    const height = Math.max(
      1, Math.floor(viewport.height * pixelRatio)
    );

    setupWrapper();

    // Render into a separate canvas.
    // Existing PDF remains visible.
    const newCanvas = document.createElement('canvas');
    const newCtx = newCanvas.getContext('2d', {
      alpha: false
    });

    if (!newCtx) throw new Error('Canvas unavailable');

    newCanvas.width = width;
    newCanvas.height = height;

    newCanvas.style.width = viewport.width + 'px';
    newCanvas.style.height = viewport.height + 'px';

    const task = page.render({
      canvasContext: newCtx,
      viewport,
      transform: [
        pixelRatio, 0,
        0, pixelRatio,
        0, 0
      ],
      background: '#ffffff'
    });

    renderTask = task;

    await task.promise;

    if (id !== renderId || activePDF !== pdfDoc) return;

    // Replace old canvas only after successful rendering.
    const oldCanvas = canvas;

    oldCanvas.width = 0;
    oldCanvas.height = 0;

    newCanvas.id = 'pdf-canvas';

    oldCanvas.replaceWith(newCanvas);

    // Update references.
    // The original constant canvas is replaced through the wrapper.
    // Keep a stable active canvas reference for later rendering.
    activeCanvas = newCanvas;

    pageWrapper.style.width = viewport.width + 'px';
    pageWrapper.style.height = viewport.height + 'px';

    pageWrapper.style.transform = 'none';

    textLayer.replaceChildren();

    textLayer.style.width = viewport.width + 'px';
    textLayer.style.height = viewport.height + 'px';

    const textContent = await page.getTextContent();

    if (id !== renderId || activePDF !== pdfDoc) return;

    if (typeof pdfjsLib.renderTextLayer === 'function') {
      const textTask = pdfjsLib.renderTextLayer({
        textContentSource: textContent,
        container: textLayer,
        viewport,
        textDivs: []
      });

      await textTask.promise;
    }

    if (id !== renderId || activePDF !== pdfDoc) return;

    renderTask = null;
    pageNum = number;

    updateUI();
    highlightCurrentPage();

    status('', false);
    restoreAnchor(anchor);

    page.cleanup();

  } catch (error) {
    if (error.name === 'RenderingCancelledException') return;

    console.error(error);
    status('Rendering error: ' + error.message);
  }
}

/* =====================================
   OPEN PDF
===================================== */

async function openPDF(file) {
  opening = true;

  ++renderId;
  searchToken++;

  textCache.clear();
  searchResults = [];
  searchIndex = -1;

  updateSearchUI();
  status('Opening PDF...');

  try {
    if (pdfDoc) {
      try {
        await pdfDoc.destroy();
      } catch {}

      pdfDoc = null;
    }

    const bytes = new Uint8Array(
      await file.arrayBuffer()
    );

    const task = pdfjsLib.getDocument({
      data: bytes,
      useSystemFonts: true,
      isEvalSupported: false,
      stopAtErrors: false
    });

    task.onProgress = progress => {
      if (progress.total) {
        status(
          'Loading PDF: ' +
          Math.round(
            progress.loaded / progress.total * 100
          ) + '%'
        );
      }
    };

    pdfDoc = await task.promise;

    pageNum = 1;
    zoom = 1;

    setupWrapper();

    pageWrapper.style.transform = 'none';

    opening = false;

    updateUI();

    await renderPage(1);

  } catch (error) {
    opening = false;

    console.error(error);

    status('PDF opening failed: ' + error.message);
  }
}

/* FILE OPENING */

$('btn-open-file').addEventListener('click', () => {
  fileInput.click();
});

fileInput.addEventListener('change', async event => {
  const file = event.target.files?.[0];

  if (!file) return;

  currentFile = file;

  $('file-name').textContent = file.name;

  const size = $('file-size');

  if (size) {
    size.textContent = formatFileSize(file.size);
  }

  if (getFileType(file) !== 'pdf') {
    status('Please select a PDF file.');
    fileInput.value = '';
    return;
  }

  ++renderId;

  if (renderTask) {
    try {
      renderTask.cancel();
    } catch {}

    renderTask = null;
  }

  await openPDF(file);

  fileInput.value = '';
});

/* =====================================
   ZOOM BUTTONS
===================================== */

async function changeZoom(nextZoom, anchor = null) {
  if (!pdfDoc || opening) return;

  zoom = Math.max(
    MIN_ZOOM,
    Math.min(MAX_ZOOM, nextZoom)
  );

  updateUI();

  await renderPage(pageNum, anchor);
}

$('btn-zoom-in').addEventListener('click', () => {
  const rect = viewer.getBoundingClientRect();

  changeZoom(
    zoom * 1.25,
    getAnchor(
      rect.left + rect.width / 2,
      rect.top + rect.height / 2
    )
  );
});

$('btn-zoom-out').addEventListener('click', () => {
  const rect = viewer.getBoundingClientRect();

  changeZoom(
    zoom / 1.25,
    getAnchor(
      rect.left + rect.width / 2,
      rect.top + rect.height / 2
    )
  );
});

/* PAGE NAVIGATION */

$('btn-prev').addEventListener('click', () => {
  if (pdfDoc && pageNum > 1) {
    renderPage(pageNum - 1);
  }
});

$('btn-next').addEventListener('click', () => {
  if (pdfDoc && pageNum < pdfDoc.numPages) {
    renderPage(pageNum + 1);
  }
});

/* FIT PAGE */

$('btn-fit').addEventListener('click', async () => {
  if (!pdfDoc) return;

  const page = await pdfDoc.getPage(pageNum);
  const base = page.getViewport({ scale: 1 });

  zoom = Math.min(
    (viewer.clientWidth - 20) / base.width,
    (viewer.clientHeight - 20) / base.height
  );

  zoom = Math.max(
    MIN_ZOOM,
    Math.min(MAX_ZOOM, zoom)
  );

  updateUI();

  viewer.scrollTo(0, 0);

  await renderPage(pageNum);
});

/* FIT WIDTH */

$('btn-fit-width').addEventListener('click', async () => {
  if (!pdfDoc) return;

  const page = await pdfDoc.getPage(pageNum);
  const base = page.getViewport({ scale: 1 });

  zoom = Math.max(
    MIN_ZOOM,
    Math.min(
      MAX_ZOOM,
      (viewer.clientWidth - 20) / base.width
    )
  );

  updateUI();

  viewer.scrollTo(0, 0);

  await renderPage(pageNum);
});

/* =====================================
   SMOOTH PINCH ZOOM
===================================== */

function touchDistance(touches) {
  return Math.hypot(
    touches[0].clientX - touches[1].clientX,
    touches[0].clientY - touches[1].clientY
  );
}

function touchMiddle(touches) {
  return {
    x: (touches[0].clientX + touches[1].clientX) / 2,
    y: (touches[0].clientY + touches[1].clientY) / 2
  };
}

viewer.addEventListener('touchstart', event => {
  if (!pdfDoc || opening || event.touches.length !== 2) return;

  const middle = touchMiddle(event.touches);

  pinch = {
    distance: touchDistance(event.touches),
    startZoom: zoom,
    nextZoom: zoom,
    anchor: getAnchor(middle.x, middle.y)
  };

  pageWrapper.style.transformOrigin = 'top left';

}, { passive: true });

viewer.addEventListener('touchmove', event => {
  if (!pinch || event.touches.length !== 2) return;

  event.preventDefault();

  const factor =
    touchDistance(event.touches) / pinch.distance;

  pinch.nextZoom = Math.max(
    MIN_ZOOM,
    Math.min(
      MAX_ZOOM,
      pinch.startZoom * factor
    )
  );

  const preview = pinch.nextZoom / pinch.startZoom;

  if (pinchFrame) {
    cancelAnimationFrame(pinchFrame);
  }

  pinchFrame = requestAnimationFrame(() => {
    pageWrapper.style.transform =
      `scale(${preview})`;

    $('zoom-level').textContent =
      Math.round(pinch.nextZoom * 100) + '%';

    pinchFrame = 0;
  });

}, { passive: false });

async function finishPinch() {
  if (!pinch) return;

  const finalZoom = pinch.nextZoom;
  const anchor = pinch.anchor;

  pinch = null;

  if (pinchFrame) {
    cancelAnimationFrame(pinchFrame);
    pinchFrame = 0;
  }

  pageWrapper.style.transform = 'none';

  if (Math.abs(finalZoom - zoom) > 0.01) {
    await changeZoom(finalZoom, anchor);
  } else {
    updateUI();
  }
}

viewer.addEventListener('touchend', event => {
  if (pinch && event.touches.length < 2) {
    finishPinch();
  }
});

viewer.addEventListener('touchcancel', finishPinch);

/* MOUSE WHEEL ZOOM */

viewer.addEventListener('wheel', event => {
  if (!pdfDoc || !(event.ctrlKey || event.metaKey)) return;

  event.preventDefault();

  changeZoom(
    zoom * (event.deltaY < 0 ? 1.12 : 0.89),
    getAnchor(event.clientX, event.clientY)
  );

}, { passive: false });

/* FULL SCREEN */

$('btn-fullscreen').addEventListener('click', async () => {
  try {
    if (!document.fullscreenElement) {
      await viewer.requestFullscreen();
    } else {
      await document.exitFullscreen();
    }
  } catch (error) {
    status('Fullscreen unavailable: ' + error.message);
  }
});

document.addEventListener('fullscreenchange', () => {
  $('btn-fullscreen').textContent =
    document.fullscreenElement
      ? 'EXIT FULL'
      : 'FULL SCREEN';
});

/* THEME */

$('btn-theme').addEventListener('click', () => {
  document.body.classList.toggle('light-mode');

  $('btn-theme').textContent =
    document.body.classList.contains('light-mode')
      ? '☀️'
      : '🌙';
});

/* SAVE PDF */

const saveButton = $('btn-save');

if (saveButton) {
  saveButton.addEventListener('click', () => {
    if (!currentFile) return;

    const url = URL.createObjectURL(currentFile);
    const link = document.createElement('a');

    link.href = url;
    link.download = currentFile.name;
    link.click();

    setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 5000);
  });
}

/* =====================================
   PDF SEARCH
===================================== */

function updateSearchUI() {
  $('search-info').textContent = searchResults.length
    ? `${searchIndex + 1} / ${searchResults.length}`
    : '0 / 0';

  $('btn-search-prev').disabled =
    searchResults.length === 0;

  $('btn-search-next').disabled =
    searchResults.length === 0;
}

async function getPageText(number) {
  if (textCache.has(number)) {
    return textCache.get(number);
  }

  const page = await pdfDoc.getPage(number);
  const content = await page.getTextContent();

  const text = content.items
    .filter(item => typeof item.str === 'string')
    .map(item => item.str)
    .join(' ');

  textCache.set(number, text);

  return text;
}

async function searchPDF() {
  if (!pdfDoc || opening) return;

  const query = $('pdf-search').value.trim();

  if (!query) {
    searchResults = [];
    searchIndex = -1;

    updateSearchUI();
    highlightCurrentPage();

    return;
  }

  const token = ++searchToken;

  searchResults = [];
  searchIndex = -1;

  updateSearchUI();

  status('Searching PDF...');

  try {
    for (
      let number = 1;
      number <= pdfDoc.numPages;
      number++
    ) {
      if (token !== searchToken || !pdfDoc) return;

      const text = await getPageText(number);

      if (
        text.toLocaleLowerCase().includes(
          query.toLocaleLowerCase()
        )
      ) {
        searchResults.push({ page: number });
      }

      if (number % 5 === 0) {
        status(
          `Searching pages ${number} / ${pdfDoc.numPages}...`
        );

        await new Promise(resolve => setTimeout(resolve, 0));
      }
    }

    if (token !== searchToken) return;

    if (searchResults.length) {
      searchIndex = 0;

      await goToSearchResult();

      status(
        `Found ${searchResults.length} matching page(s).`
      );
    } else {
      status('No matching text found.');
    }

    updateSearchUI();

  } catch (error) {
    console.error(error);
    status('Search failed: ' + error.message);
  }
}

function highlightCurrentPage() {
  const query = $('pdf-search')
    .value.trim()
    .toLocaleLowerCase();

  if (!query || !textLayer) return;

  const spans = textLayer.querySelectorAll('span');

  spans.forEach(span => {
    const value = (
      span.textContent || ''
    ).toLocaleLowerCase();

    span.classList.toggle(
      'search-highlight',
      value.includes(query)
    );
  });
}

async function goToSearchResult() {
  if (!searchResults.length || searchIndex < 0) return;

  const result = searchResults[searchIndex];

  if (result.page !== pageNum) {
    await renderPage(result.page);
  } else {
    highlightCurrentPage();
  }

  updateSearchUI();
}

$('btn-search').addEventListener('click', searchPDF);

$('pdf-search').addEventListener('keydown', event => {
  if (event.key === 'Enter') {
    searchPDF();
  }
});

$('btn-search-next').addEventListener('click', async () => {
  if (!searchResults.length) return;

  searchIndex =
    (searchIndex + 1) % searchResults.length;

  await goToSearchResult();
});

$('btn-search-prev').addEventListener('click', async () => {
  if (!searchResults.length) return;

  searchIndex =
    (searchIndex - 1 + searchResults.length) %
    searchResults.length;

  await goToSearchResult();
});

/* INITIALIZE */

updateUI();
updateSearchUI();

status('Ready to open PDF');
