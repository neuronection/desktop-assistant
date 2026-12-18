import { useCallback, useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react';

const DRAG_EXCLUDE = [
  'button',
  'input',
  'textarea',
  'select',
  'a',
  'label',
  'summary',
  '[contenteditable="true"]',
  '[role="button"]',
  '[role="link"]',
  '[role="menuitem"]',
  '[role="option"]',
  '[role="tab"]',
  '[role="slider"]',
  '[role="dialog"]',
  '[aria-modal="true"]',
  '[role="menu"]',
  '[role="listbox"]',
  '[role="tooltip"]',
  '[data-no-drag]',
].join(', ');

/**
 * Pointer-driven window drag for frameless windows. Main captures the
 * window's origin on pointer-down; frames send the absolute cursor delta
 * in screen coordinates, so the window follows the pointer without the
 * feedback loop of window-relative client coordinates or the drift of
 * per-event relative moves. Updates are fire-and-forget sends (no
 * per-frame invoke roundtrip) and only one drag session can be active.
 */
export function useWindowHeaderDrag(): (event: ReactPointerEvent) => void {
  const activeFinishRef = useRef<(() => void) | null>(null);

  useEffect(() => () => {
    activeFinishRef.current?.();
  }, []);

  return useCallback((event: ReactPointerEvent) => {
    if (event.button !== 0 || event.defaultPrevented || activeFinishRef.current) {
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
    let finished = false;
    const onMove = (move: PointerEvent): void => {
      const dx = Math.round(move.screenX - startX);
      const dy = Math.round(move.screenY - startY);
      if (dx !== lastDx || dy !== lastDy) {
        lastDx = dx;
        lastDy = dy;
        window.electronAPI.updateWindowMove(dx, dy);
      }
    };
    const finish = (): void => {
      if (finished) {
        return;
      }
      finished = true;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
      window.removeEventListener('blur', finish);
      activeFinishRef.current = null;
      window.electronAPI.endWindowMove();
    };
    activeFinishRef.current = finish;
    window.electronAPI.beginWindowMove();
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
    window.addEventListener('blur', finish);
  }, []);
}
