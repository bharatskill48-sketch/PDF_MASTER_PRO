
import * as pdfjsLib from 'pdfjs-dist';
import { getFileType, formatFileSize } from './file-validator.js';
import { initCadViewer, loadDXF } from './cad-viewer.js';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url
).toString();

const $ = id => document.getElementById(id);

const viewer = $('viewer-container');
const fileInput = $('file-input');
const canvas = $('pdf-canvas');
const ctx = canvas.getContext('2d', { alpha: false });

let pdfDoc = null;
let loadingTask = null;
let renderTask = null;
let currentFile = null;
let pageNum = 1;
let scale = 1;
let renderVersion = 0;
let pinch = null;
let cadReady = false;

const MIN_ZOOM = 0.35;
const MAX_ZOOM = 6;
const MAX_PIXELS = 10000000;
const MAX_DIMENSION = 4096;

function status(message) {
  const el = $('loading');
  if (!el) return;
  el.textContent = message;
  el.style.display = 'block';
}

function hideStatus() {
  const el = $('loading');
  if (el) el.style.display = 'none';
}

function updateUI() {
  $('zoom-level').textContent =
    Math.round(scale * 100) + '%';

  $('page-info').textContent = pdfDoc
    ? `Page ${pageNum} / ${pdfDoc.numPages}`
    : 'Page 0 / 0';

  $('btn-prev').disabled = !pdfDoc || pageNum <= 1;
  $('btn-next').disabled =
    !pdfDoc || pageNum >= pdfDoc.numPages;
  $('btn-zoom-in').disabled = !pdfDoc;
  $('btn-zoom-out').disabled = !pdfDoc;
}

function cancelRender() {
  if (renderTask) {
    try {
      renderTask.cancel();
    } catch {}
    renderTask = null;
  }
}

function showPDF() {
  canvas.style.display = 'block';

  const cad = $('cad-canvas');
  if (cad) cad.style.display = 'none';

  $('nav-bar').style.display = 'flex';
}

function showCAD() {
  canvas.style.display = 'none';

  const cad = $('cad-canvas');
  if (cad) cad.style.display = 'block';

  $('nav-bar').style.display = 'none';
}

// Save the visible reading position.
function savePosition() {
  const w = canvas.clientWidth || 1;
  const h = canvas.clientHeight || 1;

  return {
    x: (viewer.scrollLeft + viewer.clientWidth / 2) / w,
    y: (viewer.scrollTop + viewer.clientHeight / 2) / h
  };
}

function restorePosition(pos) {
  requestAnimationFrame(() => {
    viewer.scrollLeft = Math.max(
      0,
      pos.x * canvas.clientWidth - viewer.clientWidth / 2
    );

    viewer.scrollTop = Math.max(
      0,
      pos.y * canvas.clientHeight - viewer.clientHeight / 2
    );
  });
}

// Fast, memory-controlled rendering.
async function renderPage(number, savedPosition = null) {
  if (!pdfDoc) return;

  const token = ++renderVersion;
  cancelRender();

  try {
    status(`Rendering page ${number}...`);

    const doc = pdfDoc;
    const page = await doc.getPage(number);

    if (token !== renderVersion || doc !== pdfDoc) return;

    const viewport = page.getViewport({ scale });

    let ratio = Math.min(
      window.devicePixelRatio || 1,
      2,
      Math.sqrt(
        MAX_PIXELS / (viewport.width * viewport.height)
      ),
      MAX_DIMENSION / viewport.width,
      MAX_DIMENSION / viewport.height
    );

    ratio = Math.max(0.5, ratio);

    const width = Math.max(
      1, Math.floor(viewport.width * ratio)
    );

    const height = Math.max(
      1, Math.floor(viewport.height * ratio)
    );

    canvas.width = width;
    canvas.height = height;

    canvas.style.width = `${viewport.width}px`;
    canvas.style.height = `${viewport.height}px`;
    canvas.style.transform = 'none';

    const task = page.render({
      canvasContext: ctx,
      viewport,
      transform: [ratio, 0, 0, ratio, 0, 0]
    });

    renderTask = task;

    await task.promise;

    if (token !== renderVersion || doc !== pdfDoc) return;

    renderTask = null;
    pageNum = number;

    updateUI();
    hideStatus();

    if (savedPosition) {
      restorePosition(savedPosition);
    } else {
      viewer.scrollTop = 0;
      viewer.scrollLeft = 0;
    }

    page.cleanup();

    // Prepare only the next page in the background.
    prepareNextPage(number, doc);

  } catch (error) {
    if (error.name === 'RenderingCancelledException') return;

    console.error(error);
    status('Rendering error: ' + error.message);
  }
}

// Background preparation without rendering every page.
let preparationToken = 0;

function prepareNextPage(number, doc) {
  const token = ++preparationToken;

  if (number >= doc.numPages) return;

  const prepare = async () => {
    if (token !== preparationToken || doc !== pdfDoc) return;

    try {
      await doc.getPage(number + 1);
    } catch (error) {
      console.warn('Next page preparation:', error);
    }
  };

  if ('requestIdleCallback' in window) {
    requestIdleCallback(prepare, { timeout: 1500 });
  } else {
    setTimeout(prepare, 300);
  }
}

// Fit first page to screen width.
async function fitFirstPage() {
  if (!pdfDoc) return;

  const page = await pdfDoc.getPage(1);
  const original = page.getViewport({ scale: 1 });

  const available = Math.max(200, viewer.clientWidth - 24);

  scale = Math.max(
    MIN_ZOOM,
    Math.min(2, available / original.width)
  );
}

// Open large PDF.
async function openPDF(file) {
  showPDF();
  status('Reading PDF file...');

  try {
    cancelRender();

    if (loadingTask) {
      try {
        await loadingTask.destroy();
      } catch {}
      loadingTask = null;
    }

    pdfDoc = null;

    const bytes = new Uint8Array(await file.arrayBuffer());

    status('Opening first page...');

    loadingTask = pdfjsLib.getDocument({
      data: bytes,
      useSystemFonts: true,
      isEvalSupported: false,
      stopAtErrors: false
    });

    const task = loadingTask;
    const doc = await task.promise;

    if (task !== loadingTask) {
      await doc.destroy();
      return;
    }

    pdfDoc = doc;
    pageNum = 1;

    await fitFirstPage();

    updateUI();

    await renderPage(1);

  } catch (error) {
    console.error(error);
    status('PDF opening failed: ' + error.message);
  }
}

// Zoom without resetting reading position.
function changeZoom(value) {
  if (!pdfDoc) return;

  const position = savePosition();

  scale = Math.max(
    MIN_ZOOM,
    Math.min(MAX_ZOOM, value)
  );

  updateUI();
  renderPage(pageNum, position);
}

$('btn-open-file').addEventListener('click', () => {
  fileInput.click();
});

fileInput.addEventListener('change', async event => {
  const file = event.target.files[0];
  if (!file) return;

  currentFile = file;

  $('file-name').textContent = file.name;

  const size = $('file-size');
  if (size) size.textContent = formatFileSize(file.size);

  ++renderVersion;
  ++preparationToken;
  cancelRender();

  const type = getFileType(file);

  if (type === 'pdf') {
    await openPDF(file);

  } else if (type === 'cad') {
    showCAD();
    status('Opening CAD drawing...');

    try {
      if (!cadReady) {
        initCadViewer();
        cadReady = true;
      }

      if (file.name.toLowerCase().endsWith('.dxf')) {
        const result = await loadDXF(file);
        if (!result) throw new Error('DXF loading failed');
        hideStatus();
      } else {
        throw new Error(
          'DWG conversion engine is not connected.'
        );
      }

    } catch (error) {
      console.error(error);
      status(error.message);
    }

  } else {
    status('Unsupported file format.');
  }

  fileInput.value = '';
});

// Zoom buttons.
$('btn-zoom-in').addEventListener('click', () => {
  changeZoom(scale + 0.25);
});

$('btn-zoom-out').addEventListener('click', () => {
  changeZoom(scale - 0.25);
});

// Page navigation.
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

// Android pinch zoom.
function touchDistance(touches) {
  return Math.hypot(
    touches[0].clientX - touches[1].clientX,
    touches[0].clientY - touches[1].clientY
  );
}

viewer.addEventListener('touchstart', event => {
  if (event.touches.length === 2 && pdfDoc) {
    pinch = {
      distance: touchDistance(event.touches),
      startScale: scale,
      nextScale: scale
    };
  }
}, { passive: true });

viewer.addEventListener('touchmove', event => {
  if (!pinch || event.touches.length !== 2) return;

  event.preventDefault();

  const factor = touchDistance(event.touches) / pinch.distance;

  const next = Math.max(
    MIN_ZOOM,
    Math.min(MAX_ZOOM, pinch.startScale * factor)
  );

  pinch.nextScale = next;

  canvas.style.transformOrigin = 'top left';
  canvas.style.transform =
    `scale(${next / pinch.startScale})`;

  $('zoom-level').textContent =
    Math.round(next * 100) + '%';

}, { passive: false });

function finishPinch() {
  if (!pinch) return;

  const next = pinch.nextScale;
  pinch = null;

  canvas.style.transform = 'none';

  if (Math.abs(next - scale) > 0.01) {
    changeZoom(next);
  } else {
    updateUI();
  }
}

viewer.addEventListener('touchend', event => {
  if (event.touches.length < 2) finishPinch();
});

viewer.addEventListener('touchcancel', finishPinch);

// Desktop Ctrl + wheel zoom.
viewer.addEventListener('wheel', event => {
  if (!pdfDoc || !(event.ctrlKey || event.metaKey)) return;

  event.preventDefault();

  changeZoom(scale + (event.deltaY < 0 ? 0.15 : -0.15));

}, { passive: false });

// Theme.
$('btn-theme').addEventListener('click', () => {
  document.body.classList.toggle('light-mode');

  const light = document.body.classList.contains('light-mode');

  $('btn-theme').textContent = light ? '☀️' : '🌙';
});

// Fullscreen support if button exists.
const fullButton = $('btn-fullscreen');

if (fullButton) {
  fullButton.addEventListener('click', async () => {
    try {
      if (!document.fullscreenElement) {
        await viewer.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch (error) {
      status('Fullscreen unavailable.');
    }
  });
}

updateUI();
hideStatus();
