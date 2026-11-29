
export function validatePDFFile(file) {
  if (!file) {
    throw new Error("Please select a PDF file.");
  }

  if (file.size === 0) {
    throw new Error("The selected file is empty.");
  }

  const isPDF =
    file.type === "application/pdf" ||
    file.name.toLowerCase().endsWith(".pdf");

  if (!isPDF) {
    throw new Error("Only PDF files are supported.");
  }

  const maxSize = 100 * 1024 * 1024;

  if (file.size > maxSize) {
    throw new Error("PDF file is too large. Maximum size is 100 MB.");
  }

  return {
    valid: true,
    name: file.name,
    size: file.size
  };
}
