
export function setupPinchZoom(viewer, canvas, onZoom) {
  let zoom = 1;
  let startZoom = 1;
  let startDistance = 0;
  let frame = 0;
  let pendingZoom = 1;
  let active = false;

  const container = canvas.parentElement;

  const MIN_ZOOM = 0.5;
  const MAX_ZOOM = 5;

  function getDistance(touches) {
    const dx = touches[0].clientX - touches[1].clientX;
    const dy = touches[0].clientY - touches[1].clientY;
    return Math.hypot(dx, dy);
  }

  viewer.style.touchAction = "pan-x pan-y";

  viewer.addEventListener("touchstart", event => {
    if (event.touches.length !== 2) return;

    event.preventDefault();

    active = true;
    startDistance = getDistance(event.touches);
    startZoom = zoom;

    container.style.transformOrigin = "center center";
    container.style.willChange = "transform";
    container.style.transition = "none";
  }, { passive: false });

  viewer.addEventListener("touchmove", event => {
    if (!active || event.touches.length !== 2) return;

    event.preventDefault();

    const ratio = getDistance(event.touches) / startDistance;

    pendingZoom = Math.max(
      MIN_ZOOM,
      Math.min(MAX_ZOOM, startZoom * ratio)
    );

    if (frame) return;

    frame = requestAnimationFrame(() => {
      frame = 0;

      const previewScale = pendingZoom / zoom;

      container.style.transform =
        `scale3d(${previewScale}, ${previewScale}, 1)`;
    });
  }, { passive: false });

  viewer.addEventListener("touchend", event => {
    if (!active || event.touches.length >= 2) return;

    active = false;

    if (frame) {
      cancelAnimationFrame(frame);
      frame = 0;
    }

    zoom = pendingZoom;

    container.style.transform = "none";
    container.style.willChange = "auto";

    onZoom(zoom);
  }, { passive: true });

  return {
    setZoom(value) {
      zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, value));
      pendingZoom = zoom;
    },

    getZoom() {
      return zoom;
    }
  };
}
