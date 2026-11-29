
export function setupPinchZoom(viewer, canvas, onZoom) {
  let startDistance = 0;
  let startScale = 1;
  let scale = 1;
  let pendingFrame = null;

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
  }, { passive: true });

  viewer.addEventListener("touchmove", event => {
    if (event.touches.length !== 2 || !startDistance) return;

    event.preventDefault();

    scale = Math.max(
      minZoom,
      Math.min(
        maxZoom,
        startScale * distance(event.touches) / startDistance
      )
    );

    if (pendingFrame !== null) return;

    pendingFrame = requestAnimationFrame(() => {
      pendingFrame = null;
      onZoom(scale);
    });
  }, { passive: false });

  viewer.addEventListener("touchend", event => {
    if (event.touches.length < 2) {
      startDistance = 0;
    }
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
