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
