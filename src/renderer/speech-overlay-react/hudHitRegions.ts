import type { HudHitRegion } from '@shared/speechHud';

function toRegion(element: Element | null): HudHitRegion | null {
  if (!element) {
    return null;
  }
  const rect = element.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) {
    return null;
  }
  return {
    x: Math.round(rect.left),
    y: Math.round(rect.top),
    width: Math.max(1, Math.round(rect.width)),
    height: Math.max(1, Math.round(rect.height)),
  };
}

/** Only the visible HUD face/controls intercept the pointer; the glow/shadow
 * padding and the empty envelope stay click-through in main. */
export function hudHitRegionsFromStage(stage: Element | null): HudHitRegion[] {
  if (!stage) {
    return [];
  }
  const regions: HudHitRegion[] = [];
  const add = (element: Element | null): void => {
    const region = toRegion(element);
    if (region) {
      regions.push(region);
    }
  };
  add(stage.querySelector('.sh-card'));
  add(stage.querySelector('.sh-knob'));
  const orbWrap = stage.querySelector('.sh-orb-wrap');
  if (orbWrap) {
    const actions = orbWrap.querySelector('.sh-orb-actions');
    const actionsShown =
      actions !== null &&
      typeof window !== 'undefined' &&
      typeof window.getComputedStyle === 'function' &&
      window.getComputedStyle(actions).pointerEvents === 'auto';
    if (actionsShown) {
      add(orbWrap);
    } else {
      add(orbWrap.querySelector('.sh-orb'));
    }
  }
  return regions;
}

let lastReported = '';

export function reportHudHitRegions(): void {
  if (typeof document === 'undefined') {
    return;
  }
  const regions = hudHitRegionsFromStage(document.querySelector('.hud-stage'));
  const key = JSON.stringify(regions);
  if (key === lastReported) {
    return;
  }
  lastReported = key;
  window.electronAPI?.setHudHitRegions?.(regions);
}
