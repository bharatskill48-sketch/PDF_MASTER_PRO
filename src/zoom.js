
export function setupPinchZoom(viewer, canvas, onZoom) {
  let startDistance = 0;
  let startScale = 1;
  let scale = 1;
  let lastTap = 0;
  let lastTapX = 0;
  let lastTapY = 0;

  const minZoom = 0.35;
  const maxZoom = 4;

  function distance(touches) {
    const dx = touches[0].clientX - touches[1].clientX;
    const dy = touches[0].clientY - touches[1].clientY;
    return Math.hypot(dx, dy);
  }

  function handleTouchStart(event) {
    if (event.touches.length === 2) {
      startDistance = distance(event.touches);
      startScale = scale;
      return;
    }

    if (event.touches.length === 1) {
      const touch = event.touches[0];
      const now = Date.now();

      const dx = touch.clientX - lastTapX;
      const dy = touch.clientY - lastTapY;

      if (now - lastTap < 300 && Math.hypot(dx, dy) < 30) {
        scale = scale > 1 ? 1 : 2;
        onZoom(scale);
        lastTap = 0;
      } else {
        lastTap = now;
        lastTapX = touch.clientX;
        lastTapY = touch.clientY;
      }
    }
  }

  function handleTouchMove(event) {
    if (event.touches.length !== 2 || !startDistance) return;

    event.preventDefault();

    const currentDistance = distance(event.touches);

    const nextScale = Math.max(
      minZoom,
      Math.min(
        maxZoom,
        startScale * currentDistance / startDistance
      )
    );

    if (Math.abs(nextScale - scale) > 0.015) {
      scale = nextScale;
      onZoom(scale);
    }
  }

  function handleTouchEnd() {
    startDistance = 0;
  }

  viewer.style.touchAction = "pan-x pan-y";

  viewer.addEventListener("touchstart", handleTouchStart, {
    passive: true
  });

  viewer.addEventListener("touchmove", handleTouchMove, {
    passive: false
  });

  viewer.addEventListener("touchend", handleTouchEnd);

  return {
    setZoom(value) {
      scale = Math.max(minZoom, Math.min(maxZoom, value));
      onZoom(scale);
    },

    getZoom() {
      return scale;
    },

    destroy() {
      viewer.removeEventListener("touchstart", handleTouchStart);
      viewer.removeEventListener("touchmove", handleTouchMove);
      viewer.removeEventListener("touchend", handleTouchEnd);
    }
  };
}
