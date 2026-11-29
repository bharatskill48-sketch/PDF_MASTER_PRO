
export function downloadPDF(file, customName = "") {
  if (!file) {
    throw new Error("Please open a PDF first.");
  }

  const url = URL.createObjectURL(file);

  const link = document.createElement("a");

  link.href = url;
  link.download = customName.trim()
    ? customName.endsWith(".pdf")
      ? customName
      : `${customName}.pdf`
    : file.name;

  document.body.appendChild(link);
  link.click();
  link.remove();

  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);

  return true;
}
