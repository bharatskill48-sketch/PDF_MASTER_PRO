
export function createViewControls(viewer, getPDFPage, onViewChange) {
  let zoom = 1;
  let rotation = 0;

  function getViewerSize() {
    return {
      width: viewer.clientWidth,
      height: viewer.clientHeight
    };
  }

  async function fitWidth() {
    const page = await getPDFPage();
    const base = page.getViewport({ scale: 1, rotation });
    const { width } = getViewerSize();

    zoom = Math.max(0.1, (width - 30) / base.width);
    onViewChange({ zoom, rotation, mode: "width" });
  }

  async function fitPage() {
    const page = await getPDFPage();
    const base = page.getViewport({ scale: 1, rotation });
    const size = getViewerSize();

    zoom = Math.max(
      0.1,
      Math.min(
        (size.width - 30) / base.width,
        (size.height - 30) / base.height
      )
    );

    onViewChange({ zoom, rotation, mode: "page" });
  }

  function rotateLeft() {
    rotation = (rotation - 90 + 360) % 360;
    onViewChange({ zoom, rotation, mode: "custom" });
  }

  function rotateRight() {
    rotation = (rotation + 90) % 360;
    onViewChange({ zoom, rotation, mode: "custom" });
  }

  return {
    fitWidth,
    fitPage,
    rotateLeft,
    rotateRight,

    getZoom: () => zoom,
    getRotation: () => rotation
  };
}
