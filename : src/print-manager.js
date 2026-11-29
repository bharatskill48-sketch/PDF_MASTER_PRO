export function printPDF(pdfUrl) {
  if (!pdfUrl) {
    alert("Please open a PDF first.");
    return;
  }

  const printWindow = window.open(pdfUrl, "_blank");

  if (!printWindow) {
    alert("Please allow pop-ups to print the PDF.");
    return;
  }

  printWindow.addEventListener("load", () => {
    printWindow.focus();
    printWindow.print();
  });
}
