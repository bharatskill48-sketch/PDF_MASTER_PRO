
export async function searchPDF(pdfDoc, query) {
  if (!pdfDoc) {
    throw new Error("Please open a PDF first.");
  }

  query = query.trim().toLowerCase();

  if (!query) {
    return [];
  }

  const results = [];

  for (let pageNumber = 1;
       pageNumber <= pdfDoc.numPages;
       pageNumber++) {

    const page = await pdfDoc.getPage(pageNumber);
    const content = await page.getTextContent();

    const text = content.items
      .map(item => item.str || "")
      .join(" ");

    const lowerText = text.toLowerCase();

    let position = 0;

    while (true) {
      const index = lowerText.indexOf(query, position);

      if (index === -1) break;

      results.push({
        page: pageNumber,
        position: index,
        text: text.substring(
          Math.max(0, index - 40),
          Math.min(text.length, index + query.length + 40)
        )
      });

      position = index + query.length;
    }
  }

  return results;
}
