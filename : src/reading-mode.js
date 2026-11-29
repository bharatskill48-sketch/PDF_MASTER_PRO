
export function setupReadingMode(viewer) {
  let readingMode = false;

  async function enterFullscreen() {
    try {
      if (!document.fullscreenElement) {
        await viewer.requestFullscreen();
      }
      readingMode = true;
      document.body.classList.add("reading-mode");
      return true;
    } catch (error) {
      console.error("Fullscreen failed:", error);
      return false;
    }
  }

  async function exitFullscreen() {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch (error) {
      console.error("Exit fullscreen failed:", error);
    }

    readingMode = false;
    document.body.classList.remove("reading-mode");
  }

  async function toggle() {
    if (readingMode || document.fullscreenElement) {
      await exitFullscreen();
    } else {
      await enterFullscreen();
    }
  }

  document.addEventListener("fullscreenchange", () => {
    readingMode = Boolean(document.fullscreenElement);
    document.body.classList.toggle("reading-mode", readingMode);
  });

  return {
    enterFullscreen,
    exitFullscreen,
    toggle,
    isActive: () => readingMode
  };
}
