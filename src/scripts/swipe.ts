interface Swipe {
  move?: (dx: number) => void;
  /** -1 for a swipe to the left, 1 to the right, 0 when it was too short. */
  end: (direction: -1 | 0 | 1) => void;
}

/** Horizontal dragging with a finger or a mouse. Vertical scrolling and plain clicks still work. */
export function onSwipe(el: HTMLElement, { move, end }: Swipe, touchOnly = false) {
  let start: { x: number; y: number; id: number } | null = null;
  let dragging = false;

  el.addEventListener('pointerdown', (e) => {
    if (e.button || (touchOnly && e.pointerType === 'mouse')) return;
    start = { x: e.clientX, y: e.clientY, id: e.pointerId };
    dragging = false;
  });
  el.addEventListener('pointermove', (e) => {
    if (!start || e.pointerId !== start.id) return;
    const dx = e.clientX - start.x;
    if (!dragging) {
      if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(e.clientY - start.y)) return;
      dragging = true;
      el.setPointerCapture(e.pointerId);
    }
    move?.(dx);
  });
  const finish = (e: PointerEvent) => {
    if (!start || e.pointerId !== start.id) return;
    const dx = e.clientX - start.x;
    start = null;
    if (!dragging) return;
    end(e.type === 'pointercancel' || Math.abs(dx) < 40 ? 0 : dx < 0 ? -1 : 1);
    // The click that follows a drag must not open the link under the pointer.
    setTimeout(() => (dragging = false));
  };
  el.addEventListener('pointerup', finish);
  el.addEventListener('pointercancel', finish);
  el.addEventListener(
    'click',
    (e) => {
      if (!dragging) return;
      e.preventDefault();
      e.stopPropagation();
    },
    true,
  );
}
