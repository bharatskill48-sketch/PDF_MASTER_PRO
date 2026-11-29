const STORAGE_KEY = "pdfMasterProBookmarks";

function getAllBookmarks() {
  return JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
}

function saveAllBookmarks(data) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
}

export function addBookmark(fileName, pageNumber, label = "") {
  if (!fileName || !pageNumber || pageNumber < 1) {
    throw new Error("Invalid bookmark details.");
  }

  const data = getAllBookmarks();

  if (!data[fileName]) {
    data[fileName] = [];
  }

  const exists = data[fileName].some(
    item => item.pageNumber === pageNumber
  );

  if (exists) {
    return false;
  }

  data[fileName].push({
    pageNumber,
    label: label || `Page ${pageNumber}`,
    createdAt: new Date().toISOString()
  });

  saveAllBookmarks(data);
  return true;
}

export function getBookmarks(fileName) {
  const data = getAllBookmarks();
  return data[fileName] || [];
}

export function removeBookmark(fileName, pageNumber) {
  const data = getAllBookmarks();

  if (!data[fileName]) return;

  data[fileName] = data[fileName].filter(
    item => item.pageNumber !== pageNumber
  );

  saveAllBookmarks(data);
}

export function clearBookmarks(fileName) {
  const data = getAllBookmarks();
  delete data[fileName];
  saveAllBookmarks(data);
}
