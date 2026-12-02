
import * as pdfjsLib from 'pdfjs-dist';
import { getFileType, formatFileSize } from './file-validator.js';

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

let pdfDoc = null;
let currentFile = null;
let pageNum = 1;
let zoom = 1;
let renderTask = null;
let renderId = 0;
let pinch = null;
let opening = false;

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 6;
const MAX_PIXELS = 18000000;
const MAX_DIMENSION = 8192;

let pageWrapper = null;

function status(message, visible = true) {
  loading.textContent = message;
  loading.style.display = visible ? 'block' : 'none';
}

function updateUI() {
  $('zoom-level').textContent = Math.round(zoom * 100) + '%';
  $('page-info').textContent = pdfDoc
    ? `Page ${pageNum} / ${pdfDoc.numPages}`
    : 'Page 0 / 0';

  $('btn-prev').disabled = !pdfDoc || pageNum <= 1;
  $('btn-next').disabled = !pdfDoc || pageNum >= pdfDoc.numPages;
  $('btn-zoom-in').disabled = !pdfDoc || zoom >= MAX_ZOOM;
  $('btn-zoom-out').disabled = !pdfDoc || zoom <= MIN_ZOOM;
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
    flexShrink: '0'
  });

  canvas.style.display = 'block';
  canvas.style.maxWidth = 'none';

  viewer.replaceChildren(pageWrapper);
  pageWrapper.appendChild(canvas);

  Object.assign(viewer.style, {
    overflow: 'auto',
    textAlign: 'center',
    touchAction: 'pan-x pan-y',
    overscrollBehavior: 'contain'
  });
}

function getAnchor(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  const viewerRect = viewer.getBoundingClientRect();

  return {
    x: Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)),
    y: Math.max(0, Math.min(1, (clientY - rect.top) / rect.height)),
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
      0,
      anchor.x * width - anchor.screenX
    );

    viewer.scrollTop = Math.max(
      0,
      anchor.y * height - anchor.screenY
    );
  });
}

async function renderPage(number, anchor = null) {
  if (!pdfDoc || opening) return;

  const id = ++renderId;

  if (renderTask) {
    try { renderTask.cancel(); } catch {}
    renderTask = null;
  }

  try {
    status('Rendering Ultra HD page...');

    const page = await pdfDoc.getPage(number);

    if (id !== renderId) return;

    const viewport = page.getViewport({ scale: zoom });

    // Limit memory usage on large pages.
    const pixelRatio = Math.max(0.5, Math.min(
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

    canvas.width = width;
    canvas.height = height;

    canvas.style.width = viewport.width + 'px';
    canvas.style.height = viewport.height + 'px';

    pageWrapper.style.width = viewport.width + 'px';
    pageWrapper.style.height = viewport.height + 'px';

    const task = page.render({
      canvasContext: ctx,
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

    if (id !== renderId) return;

    renderTask = null;
    pageNum = number;

    updateUI();
    status('', false);

    restoreAnchor(anchor);

    page.cleanup();

  } catch (error) {
    if (error.name === 'RenderingCancelledException') return;

    console.error(error);
    status('Rendering error: ' + error.message);
  }
}

async function openPDF(file) {
  opening = true;
  status('Opening PDF...');

  try {
    if (pdfDoc) {
      try { await pdfDoc.destroy(); } catch {}
      pdfDoc = null;
    }

    const bytes = new Uint8Array(await file.arrayBuffer());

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
          Math.round(progress.loaded / progress.total * 100) + '%'
        );
      }
    };

    pdfDoc = await task.promise;

    pageNum = 1;
    zoom = 1;

    setupWrapper();
    updateUI();

    opening = false;
    await renderPage(1);

  } catch (error) {
    opening = false;
    console.error(error);
    status('PDF opening failed: ' + error.message);
  }
}

// File opening
$('btn-open-file').addEventListener('click', () => {
  fileInput.click();
});

fileInput.addEventListener('change', async event => {
  const file = event.target.files?.[0];
  if (!file) return;

  currentFile = file;

  $('file-name').textContent = file.name;

  const size = $('file-size');
  if (size) size.textContent = formatFileSize(file.size);

  const type = getFileType(file);

  if (type !== 'pdf') {
    status(
      'This PDF viewer module handles PDF files. CAD/DWG needs its separate viewer module.'
    );
    fileInput.value = '';
    return;
  }

  ++renderId;

  if (renderTask) {
    try { renderTask.cancel(); } catch {}
    renderTask = null;
  }

  await openPDF(file);
  fileInput.value = '';
});

// Zoom with focal point preservation
async function changeZoom(nextZoom, anchor = null) {
  if (!pdfDoc) return;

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
    zoom + 0.25,
    getAnchor(
      rect.left + rect.width / 2,
      rect.top + rect.height / 2
    )
  );
});

$('btn-zoom-out').addEventListener('click', () => {
  const rect = viewer.getBoundingClientRect();

  changeZoom(
    zoom - 0.25,
    getAnchor(
      rect.left + rect.width / 2,
      rect.top + rect.height / 2
    )
  );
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

// Fit entire page
const fitButton = document.getElementById('btn-fit');

if (fitButton) {
  fitButton.addEventListener('click', async () => {
    if (!pdfDoc) return;

    const page = await pdfDoc.getPage(pageNum);
    const base = page.getViewport({ scale: 1 });

    const availableWidth = viewer.clientWidth - 20;
    const availableHeight = viewer.clientHeight - 20;

    zoom = Math.min(
      availableWidth / base.width,
      availableHeight / base.height
    );

    zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom));

    updateUI();
    viewer.scrollTo(0, 0);
    await renderPage(pageNum);
  });
}

// Fit width
const fitWidthButton = document.getElementById('btn-fit-width');

if (fitWidthButton) {
  fitWidthButton.addEventListener('click', async () => {
    if (!pdfDoc) return;

    const page = await pdfDoc.getPage(pageNum);
    const base = page.getViewport({ scale: 1 });

    zoom = Math.max(
      MIN_ZOOM,
      Math.min(MAX_ZOOM, (viewer.clientWidth - 20) / base.width)
    );

    updateUI();
    await renderPage(pageNum);
  });
}

// Two finger pinch zoom
function touchDistance(touches) {
  return Math.hypot(
    touches[0].clientX - touches[1].clientX,
    touches[0].clientY - touches[1].clientY
  );
}

viewer.addEventListener('touchstart', event => {
  if (!pdfDoc || event.touches.length !== 2) return;

  const midX = (event.touches[0].clientX + event.touches[1].clientX) / 2;
  const midY = (event.touches[0].clientY + event.touches[1].clientY) / 2;

  pinch = {
    distance: touchDistance(event.touches),
    startZoom: zoom,
    nextZoom: zoom,
    anchor: getAnchor(midX, midY)
  };
}, { passive: true });

viewer.addEventListener('touchmove', event => {
  if (!pinch || event.touches.length !== 2) return;

  event.preventDefault();

  const factor = touchDistance(event.touches) / pinch.distance;

  pinch.nextZoom = Math.max(
    MIN_ZOOM,
    Math.min(MAX_ZOOM, pinch.startZoom * factor)
  );

  // Temporary visual preview; final sharp render follows.
  const preview = pinch.nextZoom / pinch.startZoom;

  canvas.style.transformOrigin = 'top left';
  canvas.style.transform = `scale(${preview})`;

  $('zoom-level').textContent =
    Math.round(pinch.nextZoom * 100) + '%';

}, { passive: false });

async function finishPinch() {
  if (!pinch) return;

  const finalZoom = pinch.nextZoom;
  const anchor = pinch.anchor;

  pinch = null;
  canvas.style.transform = 'none';

  if (Math.abs(finalZoom - zoom) > 0.01) {
    await changeZoom(finalZoom, anchor);
  } else {
    updateUI();
  }
}

viewer.addEventListener('touchend', event => {
  if (pinch && event.touches.length < 2) finishPinch();
});

viewer.addEventListener('touchcancel', finishPinch);

// Full screen
const fullButton = document.getElementById('btn-fullscreen');

if (fullButton) {
  fullButton.addEventListener('click', async () => {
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
    fullButton.textContent =
      document.fullscreenElement ? 'EXIT FULL' : 'FULL SCREEN';
  });
}

// Mouse wheel zoom
viewer.addEventListener('wheel', event => {
  if (!pdfDoc || !(event.ctrlKey || event.metaKey)) return;

  event.preventDefault();

  changeZoom(
    zoom + (event.deltaY < 0 ? 0.15 : -0.15),
    getAnchor(event.clientX, event.clientY)
  );
}, { passive: false });

// Save original PDF
const saveButton = document.getElementById('btn-save');

if (saveButton) {
  saveButton.addEventListener('click', () => {
    if (!currentFile) return;

    const url = URL.createObjectURL(currentFile);
    const link = document.createElement('a');

    link.href = url;
    link.download = currentFile.name;
    link.click();

    setTimeout(() => URL.revokeObjectURL(url), 5000);
  });
}

updateUI();
status('Ready to open PDF', true);
