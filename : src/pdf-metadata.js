
export async function getPDFMetadata(pdfDoc) {
  if (!pdfDoc) {
    throw new Error("Please open a PDF first.");
  }

  const metadata = await pdfDoc.getMetadata();

  return {
    title: metadata.info.Title || "Unknown",
    author: metadata.info.Author || "Unknown",
    subject: metadata.info.Subject || "Unknown",
    creator: metadata.info.Creator || "Unknown",
    producer: metadata.info.Producer || "Unknown",
    creationDate: metadata.info.CreationDate || "Unknown",
    modificationDate: metadata.info.ModDate || "Unknown",
    totalPages: pdfDoc.numPages
  };
}

export function formatMetadata(metadata) {
  return Object.entries(metadata)
    .map(([key, value]) => {
      return `${key}: ${value}`;
    })
    .join("\n");
}
