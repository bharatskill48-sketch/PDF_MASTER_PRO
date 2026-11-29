
const STORAGE_KEY = "pdfMasterProRecentFiles";

export function getRecentFiles() {
  try {
    return JSON.parse(
      localStorage.getItem(STORAGE_KEY) || "[]"
    );
  } catch {
    return [];
  }
}

export function addRecentFile(file) {
  if (!file) return;

  const recent = getRecentFiles();

  const updated = [
    {
      name: file.name,
      size: file.size,
      lastOpened: new Date().toISOString()
    },
    ...recent.filter(item => item.name !== file.name)
  ].slice(0, 20);

  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify(updated)
  );

  return updated;
}

export function removeRecentFile(fileName) {
  const updated = getRecentFiles().filter(
    item => item.name !== fileName
  );

  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify(updated)
  );

  return updated;
}

export function clearRecentFiles() {
  localStorage.removeItem(STORAGE_KEY);
}
