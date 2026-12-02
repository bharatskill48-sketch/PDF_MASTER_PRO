import * as pdfjsLib from 'pdfjs-dist';
import { getFileType, formatFileSize } from './file-validator.js';

// Vite Worker Setup
pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url
).toString();

// DOM Elements
const fileInput = document.getElementById('file-input');
const btnOpenFile = document.getElementById('btn-open-file');
const pdfCanvas = document.getElementById('pdf-canvas');
const cadCanvas = document.getElementById('cad-canvas');
const ctx = pdfCanvas.getContext('2d');
const pageInfo = document.getElementById('page-info');
const loading = document.getElementById('loading');
const navBar = document.getElementById('nav-bar');
const btnPrev = document.getElementById('btn-prev');
const btnNext = document.getElementById('btn-next');
const btnZoomIn = document.getElementById('btn-zoom-in');
const btnZoomOut = document.getElementById('btn-zoom-out');
const zoomLevelText = document.getElementById('zoom-level');
const btnTheme = document.getElementById('btn-theme');
const viewerContainer = document.getElementById('viewer-container');
const fileNameDisplay = document.getElementById('file-name');
const fileSizeDisplay = document.getElementById('file-size');

// State
let pdfDoc = null;
let pageNum = 1;
let scale = 1.0;
let currentFile = null;

// --- File Open Logic ---
btnOpenFile.addEventListener('click', () => fileInput.click());

fileInput.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    currentFile = file;
    fileNameDisplay.textContent = file.name;
    fileSizeDisplay.textContent = formatFileSize(file.size);
    
    const type = getFileType(file);
    
    if (type === 'pdf') {
        pdfCanvas.style.display = 'block';
        cadCanvas.style.display = 'none';
        navBar.style.display = 'flex';
        await loadPDF(file);
    } else if (type === 'cad') {
        pdfCanvas.style.display = 'none';
        cadCanvas.style.display = 'block';
        navBar.style.display = 'none';
        alert("DWG/CAD Viewer will be initialized here soon.");
        // এখানে cad-viewer লজিক কল হবে
    } else {
        alert("Unsupported file format.");
    }
});

// --- Fast PDF Loading ---
async function loadPDF(file) {
    loading.style.display = 'block';
    loading.textContent = "Fast Loading...";
    
    try {
        const arrayBuffer = await file.arrayBuffer();
        const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
        pdfDoc = await loadingTask.promise;
        
        pageNum = 1;
        scale = 1.0;
        updateZoomUI();
        await renderPage(pageNum);
        applyZoomTransform();
    } catch (error) {
        console.error(error);
        alert("Error loading PDF.");
        loading.style.display = 'none';
    }
}

// --- High Quality Rendering ---
async function renderPage(num) {
    loading.style.display = 'block';
    loading.textContent = "Rendering...";
    
    try {
        const page = await pdfDoc.getPage(num);
        
        // High DPI / Clear View (Retina Display এর জন্য)
        const pixelRatio = window.devicePixelRatio || 1;
        const viewport = page.getViewport({ scale: scale * pixelRatio });
        
        pdfCanvas.width = viewport.width;
        pdfCanvas.height = viewport.height;
        
        // CSS সাইজ ঠিক রাখা (যাতে পিক্সেল ভেঙে না যায়)
        pdfCanvas.style.width = (viewport.width / pixelRatio) + 'px';
        pdfCanvas.style.height = (viewport.height / pixelRatio) + 'px';

        const renderContext = {
            canvasContext: ctx,
            viewport: viewport
        };
        
        await page.render(renderContext).promise;
        
        loading.style.display = 'none';
        pageInfo.textContent = `Page ${pageNum} / ${pdfDoc.numPages}`;
    } catch (error) {
        console.error(error);
        loading.style.display = 'none';
    }
}

// --- Navigation ---
btnPrev.addEventListener('click', () => {
    if (pageNum <= 1) return;
    pageNum--;
    renderPage(pageNum);
});

btnNext.addEventListener('click', () => {
    if (pageNum >= pdfDoc.numPages) return;
    pageNum++;
    renderPage(pageNum);
});

// --- Unlimited Zoom Controls (UI) ---
btnZoomIn.addEventListener('click', () => {
    scale += 0.5; // দ্রুত জুম
    updateZoomUI();
    renderPage(pageNum);
});

btnZoomOut.addEventListener('click', () => {
    if (scale <= 0.5) return; 
    scale -= 0.5;
    updateZoomUI();
    renderPage(pageNum);
});

function updateZoomUI() {
    zoomLevelText.textContent = `${Math.round(scale * 100)}%`;
}

// --- PINCH TO ZOOM (2 আঙ্গুল জুম) ---
let initialDistance = 0;
let currentScale = 1.0;

viewerContainer.addEventListener('touchstart', (e) => {
    if (e.touches.length === 2) {
        initialDistance = Math.hypot(
            e.touches[0].pageX - e.touches[1].pageX,
            e.touches[0].pageY - e.touches[1].pageY
        );
        currentScale = scale;
    }
}, { passive: false });

viewerContainer.addEventListener('touchmove', (e) => {
    if (e.touches.length === 2) {
        e.preventDefault(); // স্ক্রল বন্ধ করে
        const dist = Math.hypot(
            e.touches[0].pageX - e.touches[1].pageX,
            e.touches[0].pageY - e.touches[1].pageY
        );
        const factor = dist / initialDistance;
        const newScale = currentScale * factor;
        
        // আনলিমিটেড জুম (সর্বোচ্চ 10x)
        if (newScale > 0.5 && newScale < 10) {
            scale = newScale;
            updateZoomUI();
            // পারফরম্যান্সের জন্য CSS Transform ব্যবহার
            pdfCanvas.style.transform = `scale(${scale})`;
        }
    }
}, { passive: false });

viewerContainer.addEventListener('touchend', (e) => {
    if (e.touches.length < 2 && initialDistance > 0) {
        // জুম শেষে আসল কোয়ালিটি রেন্ডার
        initialDistance = 0;
        pdfCanvas.style.transform = 'scale(1)';
        renderPage(pageNum);
    }
}, { passive: false });

// --- Theme Toggle ---
btnTheme.addEventListener('click', () => {
    document.body.classList.toggle('light-mode');
    const isLight = document.body.classList.contains('light-mode');
    btnTheme.textContent = isLight ? '☀️' : '🌙';
});

// Mouse wheel zoom (Desktop এর জন্য)
viewerContainer.addEventListener('wheel', (e) => {
    if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        if (e.deltaY < 0) {
            scale += 0.2;
        } else {
            if (scale > 0.5) scale -= 0.2;
        }
        updateZoomUI();
        renderPage(pageNum);
    }
}, { passive: false });
