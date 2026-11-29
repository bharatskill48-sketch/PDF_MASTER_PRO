
export async function extractPageText(pdfDoc, pageNumber) {
  if (!pdfDoc) {
    throw new Error("Please open a PDF first.");
  }

  if (pageNumber < 1 || pageNumber > pdfDoc.numPages) {
    throw new Error("Invalid page number.");
  }

  const page = await pdfDoc.getPage(pageNumber);
  const content = await page.getTextContent();

  return content.items
    .map(item => item.str || "")
    .join(" ");
}

export async function copyPageText(pdfDoc, pageNumber) {
  const text = await extractPageText(pdfDoc, pageNumber);

  if (!text.trim()) {
    throw new Error("No selectable text found on this page.");
  }

  if (!navigator.clipboard?.writeText) {
    throw new Error("Clipboard is not available.");
  }

  await navigator.clipboard.writeText(text);

  return true;
}
