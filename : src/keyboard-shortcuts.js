
export function setupKeyboardShortcuts({
  nextPage,
  previousPage,
  zoomIn,
  zoomOut,
  fitWidth,
  fitPage
}) {
  document.addEventListener("keydown", (event) => {
    const tag = document.activeElement?.tagName;

    if (tag === "INPUT" || tag === "TEXTAREA") {
      return;
    }

    switch (event.key) {
      case "ArrowRight":
      case "PageDown":
        event.preventDefault();
        nextPage();
        break;

      case "ArrowLeft":
      case "PageUp":
        event.preventDefault();
        previousPage();
        break;

      case "+":
      case "=":
        event.preventDefault();
        zoomIn();
        break;

      case "-":
        event.preventDefault();
        zoomOut();
        break;

      case "w":
      case "W":
        fitWidth();
        break;

      case "p":
      case "P":
        fitPage();
        break;
    }
  });
}
