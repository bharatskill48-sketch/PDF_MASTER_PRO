
import * as pdfjsLib from 'pdfjs-dist';
import { getFileType, formatFileSize } from './file-validator.js';
import { initCadViewer, loadDXF } from './cad-viewer.js';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url
).toString();

const $ = id => document.getElementById(id);

const fileInput = $('file-input');
const viewer = $('viewer-container');
const pdfCanvas = $('pdf-canvas');
const loading = $('loading');

if (!fileInput || !viewer || !pdfCanvas || !loading) {
  throw new Error(
    'Viewer HTML elements missing. Check index.html IDs.'
  );
}

const ctx = pdfCanvas.getContext('2d');

let pdfDoc = null;
let pdfLoadingTask = null;
let renderTask = null;
let renderVersion = 0;
let pageNum = 1;
let scale = 1;
let pinch = null;
let cadCanvas = null;
let cadInitialized = false;

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 6;
const MAX_PIXELS = 12000000;
const MAX_CANVAS_SIDE = 4096;

// -----------------------------
// HTML ELEMENT HELPERS
// -----------------------------

function on(id, event, callback) {
  const element = $(id);

  if (element) {
    element.addEventListener(event, callback);
  }

  return element;
}

function showLoading(message) {
  loading.textContent = message;
  loading.style.display = 'block';
}

function hideLoading() {
  loading.style.display = 'none';
}

function updateZoom() {
  const element = $('zoom-level');

  if (element) {
    element.textContent = Math.round(scale * 100) + '%';
  }
}

// -----------------------------
// CAD CANVAS
// -----------------------------

function createCadCanvas() {
  if (cadCanvas) return cadCanvas;

  cadCanvas = $('cad-canvas');

  if (!cadCanvas) {
    cadCanvas = document.createElement('canvas');
    cadCanvas.id = 'cad-canvas';
    viewer.appendChild(cadCanvas);
  }

  Object.assign(cadCanvas.style, {
    display: 'none',
    width: '100%',
    height: '100%',
    touchAction: 'none'
  });

  return cadCanvas;
}

function showPDF() {
  pdfCanvas.style.display = 'block';

  if (cadCanvas) {
    cadCanvas.style.display = 'none';
  }

  const nav = $('nav-bar');

  if (nav) nav.style.display = 'flex';
}

function showCAD() {
  pdfCanvas.style.display = 'none';

  if (cadCanvas) {
    cadCanvas.style.display = 'block';
  }

  const nav = $('nav-bar');

  if (nav) nav.style.display = 'none';
}

// -----------------------------
// PDF POSITION
// -----------------------------

function getPosition() {
  const width = pdfCanvas.clientWidth || 1;
  const height = pdfCanvas.clientHeight || 1;

  return {
    x: (viewer.scrollLeft + viewer.clientWidth / 2) / width,
    y: (viewer.scrollTop + viewer.clientHeight / 2) / height
  };
}

function restorePosition(position) {
  requestAnimationFrame(() => {
    const width = pdfCanvas.clientWidth || 1;
    const height = pdfCanvas.clientHeight || 1;

    const maxX = Math.max(
      0,
      viewer.scrollWidth - viewer.clientWidth
    );

    const maxY = Math.max(
      0,
      viewer.scrollHeight - viewer.clientHeight
    );

    viewer.scrollLeft = Math.max(
      0,
      Math.min(
        maxX,
        position.x * width - viewer.clientWidth / 2
      )
    );

    viewer.scrollTop = Math.max(
      0,
      Math.min(
        maxY,
        position.y * height - viewer.clientHeight / 2
      )
    );
  });
}

// -----------------------------
// CANCEL OLD RENDER
// -----------------------------

function cancelRendering() {
  renderVersion++;

  if (renderTask) {
    try {
      renderTask.cancel();
    } catch {}

    renderTask = null;
  }
}

// -----------------------------
// PDF PAGE RENDERING
// -----------------------------

async function renderPage(number, position = null) {
  if (!pdfDoc) return;

  const token = ++renderVersion;

  if (renderTask) {
    try {
      renderTask.cancel();
    } catch {}

    renderTask = null;
  }

  try {
    showLoading('Rendering high-quality PDF...');

    const page = await pdfDoc.getPage(number);

    if (token !== renderVersion) return;

    const viewport = page.getViewport({
      scale
    });

    const ratio = Math.min(
      window.devicePixelRatio || 1,
      2,
      Math.sqrt(
        MAX_PIXELS / Math.max(
          1,
          viewport.width * viewport.height
        )
      ),
      MAX_CANVAS_SIDE / viewport.width,
      MAX_CANVAS_SIDE / viewport.height
    );

    const width = Math.max(
      1,
      Math.floor(viewport.width * ratio)
    );

    const height = Math.max(
      1,
      Math.floor(viewport.height * ratio)
    );

    pdfCanvas.width = width;
    pdfCanvas.height = height;

    pdfCanvas.style.width = viewport.width + 'px';
    pdfCanvas.style.height = viewport.height + 'px';
    pdfCanvas.style.transform = 'none';

    const task = page.render({
      canvasContext: ctx,
      viewport,
      transform: ratio !== 1
        ? [ratio, 0, 0, ratio, 0, 0]
        : null
    });

    renderTask = task;

    await task.promise;

    if (token !== renderVersion) return;

    renderTask = null;
    pageNum = number;

    const info = $('page-info');

    if (info) {
      info.textContent =
        `Page ${pageNum} / ${pdfDoc.numPages}`;
    }

    updateZoom();
    hideLoading();

    if (position) {
      restorePosition(position);
    } else {
      viewer.scrollTop = 0;
      viewer.scrollLeft = 0;
    }

  } catch (error) {
    if (
      error.name === 'RenderingCancelledException'
    ) {
      return;
    }

    console.error('PDF Render Error:', error);

    showLoading(
      'PDF rendering failed: ' + error.message
    );
  }
}

// -----------------------------
// OPEN PDF
// -----------------------------

async function openPDF(file) {
  showPDF();
  showLoading('Opening PDF...');

  cancelRendering();

  try {
    if (pdfLoadingTask) {
      try {
        await pdfLoadingTask.destroy();
      } catch {}

      pdfLoadingTask = null;
    }

    pdfDoc = null;

    const data = new Uint8Array(
      await file.arrayBuffer()
    );

    pdfLoadingTask = pdfjsLib.getDocument({
      data,
      useSystemFonts: true,
      isEvalSupported: false
    });

    const documentResult = await pdfLoadingTask.promise;

    pdfDoc = documentResult;

    pageNum = 1;

    const page = await pdfDoc.getPage(1);

    const originalViewport = page.getViewport({
      scale: 1
    });

    const availableWidth = Math.max(
      200,
      viewer.clientWidth - 20
    );

    // Automatically fit PDF to mobile screen width.
    scale = Math.min(
      1,
      availableWidth / originalViewport.width
    );

    scale = Math.max(MIN_ZOOM, scale);

    updateZoom();

    await renderPage(1);

  } catch (error) {
    console.error('PDF Open Error:', error);

    showLoading(
      'Cannot open PDF: ' + error.message
    );
  }
}

// -----------------------------
// OPEN DXF / CAD
// -----------------------------

async function openCAD(file) {
  showCAD();

  showLoading('Preparing CAD viewer...');

  try {
    const extension = file.name
      .split('.')
      .pop()
      .toLowerCase();

    if (extension === 'dwg') {
      throw new Error(
        'DWG conversion is not enabled in this viewer yet. Please use DXF.'
      );
    }

    if (!cadInitialized) {
      createCadCanvas();
      await initCadViewer();
      cadInitialized = true;
    }

    showLoading('Loading DXF drawing...');

    const success = await loadDXF(file);

    if (success === false) {
      throw new Error('DXF loading failed.');
    }

    hideLoading();

  } catch (error) {
    console.error('CAD Error:', error);

    showLoading(
      'CAD opening failed: ' + error.message
    );
  }
}

// -----------------------------
// FILE OPEN BUTTON
// -----------------------------

on('btn-open-file', 'click', () => {
  fileInput.click();
});

fileInput.addEventListener('change', async event => {
  const file = event.target.files[0];

  if (!file) return;

  const name = $('file-name');
  const size = $('file-size');

  if (name) {
    name.textContent = file.name;
  }

  if (size) {
    size.textContent = formatFileSize(file.size);
  }

  cancelRendering();

  if (pdfLoadingTask) {
    try {
      await pdfLoadingTask.destroy();
    } catch {}

    pdfLoadingTask = null;
  }

  pdfDoc = null;

  const type = getFileType(file);

  if (type === 'pdf') {
    await openPDF(file);

  } else if (type === 'cad') {
    await openCAD(file);

  } else {
    showLoading('Unsupported file format.');
  }

  fileInput.value = '';
});

// -----------------------------
// ZOOM IN / OUT
// -----------------------------

function changeZoom(value, savedPosition = null) {
  if (!pdfDoc) return;

  const position = savedPosition || getPosition();

  scale = Math.max(
    MIN_ZOOM,
    Math.min(MAX_ZOOM, value)
  );

  updateZoom();

  renderPage(pageNum, position);
}

on('btn-zoom-in', 'click', () => {
  changeZoom(scale + 0.25);
});

on('btn-zoom-out', 'click', () => {
  changeZoom(scale - 0.25);
});

// -----------------------------
// FIT WIDTH
// -----------------------------

async function fitToWidth() {
  if (!pdfDoc) return;

  try {
    const page = await pdfDoc.getPage(pageNum);

    const viewport = page.getViewport({
      scale: 1
    });

    const width = Math.max(
      200,
      viewer.clientWidth - 20
    );

    changeZoom(width / viewport.width);

  } catch (error) {
    console.error(error);
  }
}

// -----------------------------
// PAGE NAVIGATION
// -----------------------------

on('btn-prev', 'click', () => {
  if (pdfDoc && pageNum > 1) {
    renderPage(pageNum - 1);
  }
});

on('btn-next', 'click', () => {
  if (pdfDoc && pageNum < pdfDoc.numPages) {
    renderPage(pageNum + 1);
  }
});

// -----------------------------
// TWO-FINGER PINCH ZOOM
// -----------------------------

function touchDistance(touches) {
  return Math.hypot(
    touches[0].clientX - touches[1].clientX,
    touches[0].clientY - touches[1].clientY
  );
}

viewer.addEventListener('touchstart', event => {
  if (
    event.touches.length === 2 &&
    pdfDoc
  ) {
    pinch = {
      distance: touchDistance(event.touches),
      scale,
      position: getPosition(),
      next: scale
    };
  }
}, { passive: true });

viewer.addEventListener('touchmove', event => {
  if (
    !pinch ||
    event.touches.length !== 2 ||
    !pdfDoc
  ) {
    return;
  }

  event.preventDefault();

  const factor =
    touchDistance(event.touches) / pinch.distance;

  const nextScale = Math.max(
    MIN_ZOOM,
    Math.min(
      MAX_ZOOM,
      pinch.scale * factor
    )
  );

  pinch.next = nextScale;

  // Temporary preview while fingers move.
  const preview = nextScale / pinch.scale;

  pdfCanvas.style.transformOrigin = 'top left';

  pdfCanvas.style.transform =
    `scale(${preview})`;

  const zoom = $('zoom-level');

  if (zoom) {
    zoom.textContent =
      Math.round(nextScale * 100) + '%';
  }

}, { passive: false });

function finishPinch() {
  if (!pinch) return;

  const next = pinch.next;
  const position = pinch.position;

  pinch = null;

  pdfCanvas.style.transform = 'none';

  if (Math.abs(next - scale) > 0.01) {
    changeZoom(next, position);
  } else {
    updateZoom();
  }
}

viewer.addEventListener('touchend', event => {
  if (event.touches.length < 2) {
    finishPinch();
  }
});

viewer.addEventListener(
  'touchcancel',
  finishPinch
);

// -----------------------------
// MOUSE WHEEL ZOOM
// -----------------------------

viewer.addEventListener('wheel', event => {
  if (
    !pdfDoc ||
    !(event.ctrlKey || event.metaKey)
  ) {
    return;
  }

  event.preventDefault();

  changeZoom(
    scale + (event.deltaY < 0 ? 0.15 : -0.15)
  );

}, { passive: false });

// -----------------------------
// THEME
// -----------------------------

on('btn-theme', 'click', () => {
  document.body.classList.toggle('light-mode');

  const light =
    document.body.classList.contains('light-mode');

  const button = $('btn-theme');

  if (button) {
    button.textContent = light ? '☀️' : '🌙';
  }
});

// -----------------------------
// KEYBOARD SHORTCUTS
// -----------------------------

document.addEventListener('keydown', event => {
  if (!pdfDoc) return;

  if (
    event.target &&
    ['INPUT', 'TEXTAREA'].includes(event.target.tagName)
  ) {
    return;
  }

  if (event.key === '+' || event.key === '=') {
    changeZoom(scale + 0.25);
  }

  if (event.key === '-') {
    changeZoom(scale - 0.25);
  }

  if (event.key === 'ArrowRight') {
    if (pageNum < pdfDoc.numPages) {
      renderPage(pageNum + 1);
    }
  }

  if (event.key === 'ArrowLeft') {
    if (pageNum > 1) {
      renderPage(pageNum - 1);
    }
  }
});

// -----------------------------
// INITIALIZATION
// -----------------------------

createCadCanvas();

pdfCanvas.style.display = 'block';

updateZoom();
hideLoading();

console.log('PDF MASTER PRO Viewer initialized successfully.');
