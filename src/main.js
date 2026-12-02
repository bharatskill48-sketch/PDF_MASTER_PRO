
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
const ctx = pdfCanvas.getContext('2d');
const loading = $('loading');

let pdfDoc = null;
let pageNum = 1;
let scale = 1;
let renderTask = null;
let renderVersion = 0;
let pinch = null;
let cadInitialized = false;

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 6;
const MAX_PIXELS = 12000000;

function showLoading(message) {
  loading.textContent = message;
  loading.style.display = 'block';
}

function hideLoading() {
  loading.style.display = 'none';
}

function updateZoom() {
  $('zoom-level').textContent =
    Math.round(scale * 100) + '%';
}

function createCadCanvas() {
  let canvas = $('cad-canvas');

  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.id = 'cad-canvas';
    viewer.appendChild(canvas);
  }

  Object.assign(canvas.style, {
    width: '100%',
    height: '100%',
    display: 'none',
    touchAction: 'none'
  });

  return canvas;
}

const cadCanvas = createCadCanvas();

function showPDF() {
  pdfCanvas.style.display = 'block';
  cadCanvas.style.display = 'none';
  $('nav-bar').style.display = 'flex';
}

function showCAD() {
  pdfCanvas.style.display = 'none';
  cadCanvas.style.display = 'block';
  $('nav-bar').style.display = 'none';
}

function getPosition() {
  return {
    x: viewer.scrollLeft,
    y: viewer.scrollTop
  };
}

function restorePosition(position) {
  requestAnimationFrame(() => {
    viewer.scrollLeft = position.x;
    viewer.scrollTop = position.y;
  });
}

async function renderPage(number, preserve = false) {
  if (!pdfDoc) return;

  const token = ++renderVersion;
  const position = preserve ? getPosition() : null;

  if (renderTask) {
    try { renderTask.cancel(); } catch {}
    renderTask = null;
  }

  try {
    showLoading('Rendering PDF...');

    const page = await pdfDoc.getPage(number);

    if (token !== renderVersion) return;

    const viewport = page.getViewport({ scale });

    const ratio = Math.min(
      window.devicePixelRatio || 1,
      2,
      Math.sqrt(
        MAX_PIXELS /
        (viewport.width * viewport.height)
      ),
      4096 / viewport.width,
      4096 / viewport.height
    );

    pdfCanvas.width = Math.max(
      1, Math.floor(viewport.width * ratio)
    );

    pdfCanvas.height = Math.max(
      1, Math.floor(viewport.height * ratio)
    );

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

    $('page-info').textContent =
      `Page ${pageNum} / ${pdfDoc.numPages}`;

    updateZoom();
    hideLoading();

    if (position) restorePosition(position);

  } catch (error) {
    if (error.name === 'RenderingCancelledException') return;

    console.error(error);
    showLoading('PDF Error: ' + error.message);
  }
}

async function openPDF(file) {
  showPDF();
  showLoading('Opening PDF...');

  try {
    if (pdfDoc) {
      await pdfDoc.destroy();
      pdfDoc = null;
    }

    const data = new Uint8Array(
      await file.arrayBuffer()
    );

    pdfDoc = await pdfjsLib.getDocument({
      data,
      useSystemFonts: true,
      isEvalSupported: false
    }).promise;

    pageNum = 1;
    scale = 1;
    updateZoom();

    await renderPage(1);

  } catch (error) {
    console.error(error);
    showLoading('Cannot open PDF: ' + error.message);
  }
}

async function openCAD(file) {
  showCAD();
  showLoading('Opening CAD...');

  try {
    if (!cadInitialized) {
      initCadViewer();
      cadInitialized = true;
    }

    if (file.name.toLowerCase().endsWith('.dwg')) {
      throw new Error(
        'DWG conversion is not connected yet. Please use DXF.'
      );
    }

    const success = await loadDXF(file);

    if (!success) {
      throw new Error('DXF loading failed');
    }

    hideLoading();

  } catch (error) {
    console.error(error);
    showLoading(error.message);
  }
}

$('btn-open-file').addEventListener('click', () => {
  fileInput.click();
});

fileInput.addEventListener('change', async event => {
  const file = event.target.files[0];
  if (!file) return;

  $('file-name').textContent = file.name;

  const size = $('file-size');
  if (size) size.textContent = formatFileSize(file.size);

  ++renderVersion;

  if (renderTask) {
    try { renderTask.cancel(); } catch {}
    renderTask = null;
  }

  if (pdfDoc) {
    try { await pdfDoc.destroy(); } catch {}
    pdfDoc = null;
  }

  const type = getFileType(file);

  if (type === 'pdf') {
    await openPDF(file);
  } else if (type === 'cad') {
    await openCAD(file);
  } else {
    showLoading('Unsupported file format');
  }

  fileInput.value = '';
});

function changeZoom(value) {
  if (!pdfDoc) return;

  const position = getPosition();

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

// Android two-finger pinch zoom
function distance(touches) {
  return Math.hypot(
    touches[0].clientX - touches[1].clientX,
    touches[0].clientY - touches[1].clientY
  );
}

viewer.addEventListener('touchstart', e => {
  if (e.touches.length === 2 && pdfDoc) {
    pinch = {
      distance: distance(e.touches),
      scale
    };
  }
}, { passive: true });

viewer.addEventListener('touchmove', e => {
  if (!pinch || e.touches.length !== 2) return;

  e.preventDefault();

  const next = Math.max(
    MIN_ZOOM,
    Math.min(
      MAX_ZOOM,
      pinch.scale * distance(e.touches) / pinch.distance
    )
  );

  pdfCanvas.style.transformOrigin = 'top left';
  pdfCanvas.style.transform =
    `scale(${next / pinch.scale})`;

  pinch.next = next;
  $('zoom-level').textContent =
    Math.round(next * 100) + '%';

}, { passive: false });

function finishPinch() {
  if (!pinch) return;

  const next = pinch.next || scale;
  pinch = null;

  pdfCanvas.style.transform = 'none';

  if (Math.abs(next - scale) > 0.01) {
    changeZoom(next);
  }
}

viewer.addEventListener('touchend', e => {
  if (e.touches.length < 2) finishPinch();
});

viewer.addEventListener('touchcancel', finishPinch);

// Green / Light Theme
$('btn-theme').addEventListener('click', () => {
  document.body.classList.toggle('light-mode');

  const light =
    document.body.classList.contains('light-mode');

  $('btn-theme').textContent =
    light ? '☀️' : '🌙';
});

// Desktop zoom
viewer.addEventListener('wheel', e => {
  if (!pdfDoc || !(e.ctrlKey || e.metaKey)) return;

  e.preventDefault();

  changeZoom(
    scale + (e.deltaY < 0 ? 0.15 : -0.15)
  );
}, { passive: false });

updateZoom();
hideLoading();
createCadCanvas();
