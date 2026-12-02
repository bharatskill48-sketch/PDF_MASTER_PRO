import { isValidFile, getFileType } from './file-validator.js';

// DOM Elements
const fileInput = document.getElementById('file-input');
const btnOpenFile = document.getElementById('btn-open-file');
const canvas = document.getElementById('pdf-canvas');
const ctx = canvas.getContext('2d');
const pageInfo = document.getElementById('page-info');
const loading = document.getElementById('loading');
const btnPrev = document.getElementById('btn-prev');
const btnNext = document.getElementById('btn-next');
const btnZoomIn = document.getElementById('btn-zoom-in');
const btnZoomOut = document.getElementById('btn-zoom-out');
const zoomLevelText = document.getElementById('zoom-level');
const btnTheme = document.getElementById('btn-theme');
const btnOcr = document.getElementById('btn-ocr');
const searchInput = document.getElementById('search-input');
const btnSearch = document.getElementById('btn-search');

// Variables
let pdfDoc = null;
let pageNum = 1;
let scale = 1.0;
let currentFile = null;

// PDF.js Worker Setup
pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

// --- File Opening Logic ---
btnOpenFile.addEventListener('click', () => fileInput.click());

fileInput.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    if (!isValidFile(file)) {
        alert("Unsupported file format! Please select a PDF or DWG file.");
        return;
    }

    currentFile = file;
    const type = getFileType(file);

    if (type === 'pdf') {
        loadPDF(file);
    } else if (type === 'cad') {
        alert("DWG/CAD viewer is loading... (Feature coming soon)");
        // এখানে cad-viewer.js এর লজিক কল করবেন
    }
});

// --- PDF Loading ---
async function loadPDF(file) {
    loading.style.display = 'block';
    const fileReader = new FileReader();
    
    fileReader.onload = async function() {
        const typedarray = new Uint8Array(this.result);
        try {
            pdfDoc = await pdfjsLib.getDocument(typedarray).promise;
            pageNum = 1;
            renderPage(pageNum);
        } catch (error) {
            console.error("Error loading PDF:", error);
            alert("Failed to load PDF.");
            loading.style.display = 'none';
        }
    };
    fileReader.readAsArrayBuffer(file);
}

// --- Render Page ---
async function renderPage(num) {
    loading.style.display = 'block';
    try {
        const page = await pdfDoc.getPage(num);
        const viewport = page.getViewport({ scale: scale });
        
        canvas.height = viewport.height;
        canvas.width = viewport.width;

        const renderContext = {
            canvasContext: ctx,
            viewport: viewport
        };
        
        await page.render(renderContext).promise;
        loading.style.display = 'none';
        pageInfo.textContent = `Page ${pageNum} / ${pdfDoc.numPages}`;
        
        // Reset search highlights on page change
        clearHighlights();
    } catch (error) {
        console.error(error);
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

// --- Zoom Controls ---
btnZoomIn.addEventListener('click', () => {
    scale += 0.2;
    if (scale > 3.0) scale = 3.0;
    zoomLevelText.textContent = `${Math.round(scale * 100)}%`;
    renderPage(pageNum);
});

btnZoomOut.addEventListener('click', () => {
    scale -= 0.2;
    if (scale < 0.4) scale = 0.4;
    zoomLevelText.textContent = `${Math.round(scale * 100)}%`;
    renderPage(pageNum);
});

// --- Theme Toggle ---
btnTheme.addEventListener('click', () => {
    document.body.classList.toggle('light-mode');
    const isLight = document.body.classList.contains('light-mode');
    btnTheme.textContent = isLight ? '🌙' : '☀️';
});

// --- Search Functionality (Basic Text Search in current page) ---
btnSearch.addEventListener('click', async () => {
    const query = searchInput.value.trim().toLowerCase();
    if (!query || !pdfDoc) return;

    loading.style.display = 'block';
    try {
        const page = await pdfDoc.getPage(pageNum);
        const textContent = await page.getTextContent();
        
        let found = false;
        textContent.items.forEach(item => {
            if (item.str.toLowerCase().includes(query)) {
                found = true;
            }
        });

        if (found) {
            alert(`Found "${query}" on this page! (Highlighting feature requires advanced integration)`);
        } else {
            alert(`"${query}" not found on page ${pageNum}.`);
        }
    } catch (err) {
        console.error(err);
    }
    loading.style.display = 'none';
});

function clearHighlights() {
    // প্লেসহোল্ডার: ভবিষ্যতে সার্চ হাইলাইট রিমুভ করার জন্য
}

// --- OCR Functionality ---
btnOcr.addEventListener('click', async () => {
    if (!currentFile) {
        alert("Please open a file first.");
        return;
    }

    loading.style.display = 'block';
    loading.textContent = "Running OCR... Please wait.";

    try {
        const result = await Tesseract.recognize(
            canvas, // সরাসরি ক্যানভাস থেকে ইমেজ নিচ্ছে
            'eng', // ভাষা (বাংলার জন্য 'ben' দিতে পারেন)
            { logger: m => console.log(m) }
        );
        
        console.log("OCR Result:", result.data.text);
        alert("OCR Complete! Check the console (F12) for extracted text.");
        // এখানে চাইলে result.data.text কে UI-তে দেখাতে পারেন
    } catch (error) {
        console.error("OCR Error:", error);
        alert("OCR failed.");
    }
    
    loading.style.display = 'none';
    loading.textContent = "Loading...";
});
