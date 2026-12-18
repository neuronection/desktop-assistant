import { useCallback, type PointerEvent as ReactPointerEvent } from 'react';

const DRAG_EXCLUDE = 'button, input, textarea, select, a, label, summary, [contenteditable="true"], [role="button"], [role="link"], [role="menuitem"], [role="option"], [role="tab"], [role="slider"], [data-no-drag]';

/**
 * Pointer-driven window drag for frameless windows. Main captures the
 * window's origin on pointer-down; frames send the absolute cursor delta
 * in screen coordinates, so the window follows the pointer without the
 * feedback loop of window-relative client coordinates or the drift of
 * per-event relative moves.
 */
export function useWindowHeaderDrag(): (event: ReactPointerEvent) => void {
  return useCallback((event: ReactPointerEvent) => {
    if (event.button !== 0) {
      return;
    }
    const target = event.target as HTMLElement | null;
    if (!target || target.closest(DRAG_EXCLUDE)) {
      return;
    }
    event.preventDefault();
    const startX = event.screenX;
    const startY = event.screenY;
    let lastDx = 0;
    let lastDy = 0;
    void window.electronAPI.beginWindowMove();
    const onMove = (move: PointerEvent): void => {
      const dx = Math.round(move.screenX - startX);
      const dy = Math.round(move.screenY - startY);
      if (dx !== lastDx || dy !== lastDy) {
        lastDx = dx;
        lastDy = dy;
        void window.electronAPI.updateWindowMove(dx, dy);
      }
    };
    const finish = (): void => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
      void window.electronAPI.endWindowMove();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
  }, []);
}
