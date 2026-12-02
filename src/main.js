
import * as pdfjsLib from 'pdfjs-dist';
import { CadViewer } from '@cadview/core';
import { dwgConverter, initWasm } from '@cadview/dwg';
import { getFileType, formatFileSize } from './file-validator.js';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url
).toString();

const $ = id => document.getElementById(id);

const fileInput = $('file-input');
const viewerContainer = $('viewer-container');
const pdfCanvas = $('pdf-canvas');
const ctx = pdfCanvas.getContext('2d');
const pageInfo = $('page-info');
const loading = $('loading');
const navBar = $('nav-bar');
const zoomText = $('zoom-level');

const fileNameDisplay = $('file-name');
const fileSizeDisplay = $('file-size');

let pdfDoc = null;
let pageNum = 1;
let scale = 1;
let renderTask = null;
let renderVersion = 0;
let currentFile = null;
let cadViewer = null;
let cadCanvas = null;
let cadReady = false;
let pinch = null;

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 6;
const MAX_PIXELS = 12000000;

// Create CAD canvas automatically.
function createCadCanvas() {
  if (cadCanvas) return cadCanvas;

  cadCanvas = document.createElement('canvas');
  cadCanvas.id = 'cad-canvas';

  Object.assign(cadCanvas.style, {
    display: 'none',
    width: '100%',
    height: '100%',
    touchAction: 'none'
  });

  viewerContainer.appendChild(cadCanvas);
  return cadCanvas;
}

// CAD initialization.
async function initCAD() {
  if (cadReady) return;

  const canvas = createCadCanvas();

  cadViewer = new CadViewer(canvas, {
    theme: 'dark',
    formatConverters: [dwgConverter]
  });

  cadReady = true;
}

// UI
function setLoading(message) {
  loading.textContent = message;
  loading.style.display = 'block';
}

function hideLoading() {
  loading.style.display = 'none';
}

function updateZoom() {
  zoomText.textContent = Math.round(scale * 100) + '%';
}

function showPDF() {
  pdfCanvas.style.display = 'block';

  if (cadCanvas) cadCanvas.style.display = 'none';

  navBar.style.display = 'flex';
}

function showCAD() {
  pdfCanvas.style.display = 'none';
  if (cadCanvas) cadCanvas.style.display = 'block';

  navBar.style.display = 'none';
}

// Remember current PDF viewing position.
function getPosition() {
  const width = pdfCanvas.clientWidth || 1;
  const height = pdfCanvas.clientHeight || 1;

  return {
    x: (viewerContainer.scrollLeft +
      viewerContainer.clientWidth / 2) / width,

    y: (viewerContainer.scrollTop +
      viewerContainer.clientHeight / 2) / height
  };
}

function restorePosition(pos) {
  requestAnimationFrame(() => {
    viewerContainer.scrollLeft = Math.max(
      0,
      pos.x * pdfCanvas.clientWidth -
      viewerContainer.clientWidth / 2
    );

    viewerContainer.scrollTop = Math.max(
      0,
      pos.y * pdfCanvas.clientHeight -
      viewerContainer.clientHeight / 2
    );
  });
}

// PDF Rendering
async function renderPage(num, preserve = false) {
  if (!pdfDoc) return;

  const token = ++renderVersion;
  const saved = preserve ? getPosition() : null;

  if (renderTask) {
    try {
      renderTask.cancel();
    } catch {}
    renderTask = null;
  }

  try {
    setLoading('Rendering high-quality PDF...');

    const page = await pdfDoc.getPage(num);

    if (token !== renderVersion) return;

    const viewport = page.getViewport({ scale });

    const pixelRatio = Math.min(
      window.devicePixelRatio || 1,
      2,
      Math.sqrt(
        MAX_PIXELS / (viewport.width * viewport.height)
      ),
      4096 / viewport.width,
      4096 / viewport.height
    );

    const width = Math.max(
      1, Math.floor(viewport.width * pixelRatio)
    );

    const height = Math.max(
      1, Math.floor(viewport.height * pixelRatio)
    );

    pdfCanvas.width = width;
    pdfCanvas.height = height;

    pdfCanvas.style.width = viewport.width + 'px';
    pdfCanvas.style.height = viewport.height + 'px';
    pdfCanvas.style.transform = 'none';

    const task = page.render({
      canvasContext: ctx,
      viewport,
      transform: pixelRatio !== 1
        ? [pixelRatio, 0, 0, pixelRatio, 0, 0]
        : null
    });

    renderTask = task;

    await task.promise;

    if (token !== renderVersion) return;

    renderTask = null;
    pageNum = num;

    pageInfo.textContent =
      `Page ${pageNum} / ${pdfDoc.numPages}`;

    updateZoom();
    hideLoading();

    if (saved) restorePosition(saved);

  } catch (error) {
    if (error.name === 'RenderingCancelledException') return;

    console.error(error);
    setLoading('PDF rendering failed: ' + error.message);
  }
}

// Open PDF
async function openPDF(file) {
  showPDF();
  setLoading('Opening PDF...');

  try {
    if (pdfDoc) {
      await pdfDoc.destroy();
      pdfDoc = null;
    }

    const data = new Uint8Array(await file.arrayBuffer());

    const task = pdfjsLib.getDocument({
      data,
      useSystemFonts: true,
      isEvalSupported: false
    });

    pdfDoc = await task.promise;

    pageNum = 1;
    scale = 1;

    updateZoom();
    await renderPage(1);

  } catch (error) {
    console.error(error);
    setLoading('Cannot open PDF: ' + error.message);
  }
}

// Open CAD / DXF / DWG
async function openCAD(file) {
  showCAD();
  setLoading('Preparing CAD engine...');

  try {
    await initCAD();

    // Load selected drawing.
    setLoading('Loading CAD drawing...');

    await cadViewer.loadFile(file);

    cadViewer.fitToView();

    hideLoading();

  } catch (error) {
    console.error(error);
    setLoading(
      'CAD opening failed: ' + error.message
    );
  }
}

// File selection
$('btn-open-file').addEventListener('click', () => {
  fileInput.click();
});

fileInput.addEventListener('change', async event => {
  const file = event.target.files[0];
  if (!file) return;

  currentFile = file;

  fileNameDisplay.textContent = file.name;

  if (fileSizeDisplay) {
    fileSizeDisplay.textContent =
      formatFileSize(file.size);
  }

  const extension =
    file.name.split('.').pop().toLowerCase();

  ++renderVersion;

  if (renderTask) {
    try {
      renderTask.cancel();
    } catch {}
    renderTask = null;
  }

  if (extension === 'pdf') {
    await openPDF(file);
  } else if (
    ['dxf', 'dwg'].includes(extension)
  ) {
    if (pdfDoc) {
      try {
        await pdfDoc.destroy();
      } catch {}
      pdfDoc = null;
    }

    await openCAD(file);
  } else {
    setLoading('Unsupported file format.');
  }

  fileInput.value = '';
});

// Zoom controls
function changeZoom(value) {
  if (!pdfDoc) return;

  const pos = getPosition();

  scale = Math.max(
    MIN_ZOOM,
    Math.min(MAX_ZOOM, value)
  );

  updateZoom();
  renderPage(pageNum, true);
}

$('btn-zoom-in').addEventListener('click', () => {
  changeZoom(scale + 0.25);
});

$('btn-zoom-out').addEventListener('click', () => {
  changeZoom(scale - 0.25);
});

// Page navigation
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

// Two-finger pinch zoom for PDF.
function touchDistance(touches) {
  return Math.hypot(
    touches[0].clientX - touches[1].clientX,
    touches[0].clientY - touches[1].clientY
  );
}

viewerContainer.addEventListener('touchstart', e => {
  if (e.touches.length === 2 && pdfDoc) {
    pinch = {
      distance: touchDistance(e.touches),
      scale,
      x: e.touches[0].clientX,
      y: e.touches[0].clientY
    };
  }
}, { passive: true });

viewerContainer.addEventListener('touchmove', e => {
  if (!pinch || e.touches.length !== 2 || !pdfDoc) return;

  e.preventDefault();

  const factor = touchDistance(e.touches) / pinch.distance;

  const nextScale = Math.max(
    MIN_ZOOM,
    Math.min(MAX_ZOOM, pinch.scale * factor)
  );

  const preview = nextScale / pinch.scale;

  pdfCanvas.style.transformOrigin = 'top left';
  pdfCanvas.style.transform = `scale(${preview})`;

  zoomText.textContent = Math.round(nextScale * 100) + '%';

  pinch.nextScale = nextScale;

}, { passive: false });

function finishPinch() {
  if (!pinch) return;

  const next = pinch.nextScale || scale;

  pinch = null;

  pdfCanvas.style.transform = 'none';

  if (Math.abs(next - scale) > 0.01) {
    changeZoom(next);
  }
}

viewerContainer.addEventListener('touchend', e => {
  if (e.touches.length < 2) finishPinch();
});

viewerContainer.addEventListener('touchcancel', finishPinch);

// Theme
$('btn-theme').addEventListener('click', () => {
  document.body.classList.toggle('light-mode');

  const light =
    document.body.classList.contains('light-mode');

  $('btn-theme').textContent = light ? '☀️' : '🌙';

  if (cadViewer) {
    cadViewer.setTheme(light ? 'light' : 'dark');
  }
});

// Mouse wheel zoom
viewerContainer.addEventListener('wheel', e => {
  if (!e.ctrlKey && !e.metaKey) return;

  if (!pdfDoc) return;

  e.preventDefault();

  changeZoom(
    scale + (e.deltaY < 0 ? 0.15 : -0.15)
  );

}, { passive: false });

// Initial state
createCadCanvas();
updateZoom();
hideLoading();
