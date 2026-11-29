
export function setupPinchZoom(viewer, canvas, onZoom) {
  let startDistance = 0;
  let startScale = 1;
  let lastTap = 0;
  let scale = 1;

  const minZoom = 0.35;
  const maxZoom = 4;

  function distance(touches) {
    const dx = touches[0].clientX - touches[1].clientX;
    const dy = touches[0].clientY - touches[1].clientY;

    return Math.hypot(dx, dy);
  }

  viewer.addEventListener("touchstart", event => {
    if (event.touches.length === 2) {
      startDistance = distance(event.touches);
      startScale = scale;
    }

    if (event.touches.length === 1) {
      const now = Date.now();

      if (now - lastTap < 300) {
        scale = Math.min(scale * 1.5, maxZoom);
        onZoom(scale);
      }

      lastTap = now;
    }
  }, { passive: true });

  viewer.addEventListener("touchmove", event => {
    if (event.touches.length !== 2 || !startDistance) return;

    const currentDistance = distance(event.touches);

    scale = Math.max(
      minZoom,
      Math.min(
        maxZoom,
        startScale * currentDistance / startDistance
      )
    );

    onZoom(scale);
  }, { passive: true });

  viewer.addEventListener("touchend", () => {
    startDistance = 0;
  }, { passive: true });

  return {
    setZoom(value) {
      scale = Math.max(minZoom, Math.min(maxZoom, value));
      onZoom(scale);
    },

    getZoom() {
      return scale;
    }
  };
}
