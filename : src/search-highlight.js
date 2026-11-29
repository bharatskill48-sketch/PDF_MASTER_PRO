
export async function highlightSearchText(
  pdfDoc,
  pageNumber,
  query,
  scale = 1
) {
  if (!pdfDoc || !query) return [];

  const page = await pdfDoc.getPage(pageNumber);
  const content = await page.getTextContent();

  const matches = [];
  const normalizedQuery = query.toLowerCase();

  for (const item of content.items) {
    if (!item.str) continue;

    const text = item.str.toLowerCase();
    const index = text.indexOf(normalizedQuery);

    if (index === -1) continue;

    const transform = item.transform;
    const x = transform[4] * scale;
    const y = transform[5] * scale;

    const width = item.width * scale;
    const height = Math.abs(transform[3]) * scale;

    matches.push({
      x,
      y,
      width,
      height,
      text: item.str
    });
  }

  return matches;
}
