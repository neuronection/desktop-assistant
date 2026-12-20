// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { hudHitRegionsFromStage } from '@renderer/speech-overlay-react/hudHitRegions';

function withRect(element: Element, rect: { left: number; top: number; width: number; height: number }): void {
  element.getBoundingClientRect = () =>
    ({
      ...rect,
      x: rect.left,
      y: rect.top,
      right: rect.left + rect.width,
      bottom: rect.top + rect.height,
      toJSON: () => ({}),
    }) as DOMRect;
}

describe('HUD hit regions', () => {
  it('reports the visible card face only, excluding the glow padding', () => {
    const stage = document.createElement('div');
    const card = document.createElement('div');
    card.className = 'sh-card';
    withRect(card, { left: 10, top: 30, width: 400, height: 72 });
    stage.appendChild(card);
    expect(hudHitRegionsFromStage(stage)).toEqual([{ x: 10, y: 30, width: 400, height: 72 }]);
  });

  it('reports the dock knob face and not its hover glow', () => {
    const stage = document.createElement('div');
    const knob = document.createElement('div');
    knob.className = 'sh-knob';
    withRect(knob, { left: 200, top: 2, width: 220, height: 48 });
    stage.appendChild(knob);
    expect(hudHitRegionsFromStage(stage)).toEqual([{ x: 200, y: 2, width: 220, height: 48 }]);
  });

  it('rounds fractional layout boxes without inflating their size', () => {
    const stage = document.createElement('div');
    const knob = document.createElement('div');
    knob.className = 'sh-knob';
    withRect(knob, { left: 200.5, top: 10.5, width: 220.4, height: 48.4 });
    stage.appendChild(knob);
    expect(hudHitRegionsFromStage(stage)).toEqual([{ x: 201, y: 11, width: 220, height: 48 }]);
  });

  it('expands the dot hit region to its hover strip only while it is shown', () => {
    const stage = document.createElement('div');
    const wrap = document.createElement('div');
    wrap.className = 'sh-orb-wrap';
    withRect(wrap, { left: 500, top: 560, width: 92, height: 28 });
    const orb = document.createElement('button');
    orb.className = 'sh-orb';
    withRect(orb, { left: 564, top: 560, width: 28, height: 28 });
    const actions = document.createElement('div');
    actions.className = 'sh-orb-actions';
    const style = vi.spyOn(window, 'getComputedStyle').mockReturnValue({ pointerEvents: 'none' } as CSSStyleDeclaration);
    wrap.append(actions, orb);
    stage.appendChild(wrap);

    expect(hudHitRegionsFromStage(stage)).toEqual([{ x: 564, y: 560, width: 28, height: 28 }]);
    style.mockReturnValue({ pointerEvents: 'auto' } as CSSStyleDeclaration);
    expect(hudHitRegionsFromStage(stage)).toEqual([{ x: 500, y: 560, width: 92, height: 28 }]);
    style.mockRestore();
  });

  it('ignores zero-size and missing elements', () => {
    const stage = document.createElement('div');
    const card = document.createElement('div');
    card.className = 'sh-card';
    withRect(card, { left: 0, top: 0, width: 0, height: 0 });
    stage.appendChild(card);
    expect(hudHitRegionsFromStage(stage)).toEqual([]);
    expect(hudHitRegionsFromStage(null)).toEqual([]);
  });
});
