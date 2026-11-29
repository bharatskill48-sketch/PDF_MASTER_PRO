
export function handlePDFError(error) {
  console.error("PDF MASTER PRO Error:", error);

  let message = "Something went wrong.";

  if (error?.name === "InvalidPDFException") {
    message = "Invalid or damaged PDF file.";
  } else if (error?.name === "PasswordException") {
    message = "This PDF requires a password.";
  } else if (error?.name === "MissingPDFException") {
    message = "PDF file is missing.";
  } else if (error?.name === "RenderingCancelledException") {
    message = "Page rendering was cancelled.";
  } else if (error?.name === "AbortException") {
    message = "PDF operation was interrupted.";
  } else if (error?.message) {
    message = error.message;
  }

  const toast = document.getElementById("toast");

  if (toast) {
    toast.textContent = message;
    toast.classList.add("show");
  } else {
    alert(message);
  }

  return message;
}
