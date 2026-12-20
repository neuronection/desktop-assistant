// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import {
  computeTranscriptAnchorVisibility,
  findTranscriptResponseRow,
  findTranscriptScrollContainer,
  measureTranscriptAnchorVisibility,
  reserveTranscriptResponseSpace,
  scrollTranscriptToResponseStart,
} from '@renderer/chat-react/transcriptScroll';

function transcript(): HTMLElement {
  const root = document.createElement('div');
  root.innerHTML = `
    <div role="log">
      <div data-message-id="u1">user</div>
      <div data-message-id="a1">first answer</div>
      <div data-message-id="a2">last answer</div>
      <div data-as="chat-transcript-live">live answer</div>
    </div>
  `;
  return root;
}

afterEach(() => {
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  vi.restoreAllMocks();
});

describe('reserveTranscriptResponseSpace', () => {
  it('reserves the scroll viewport minus its bottom padding as response space', () => {
    const root = transcript();
    const scroller = root.querySelector<HTMLElement>('[role="log"]')!;
    Object.defineProperty(scroller, 'clientHeight', { configurable: true, value: 420 });
    vi.spyOn(window, 'getComputedStyle').mockReturnValue({ paddingBottom: '16px' } as CSSStyleDeclaration);

    expect(findTranscriptScrollContainer(root)).toBe(scroller);
    expect(reserveTranscriptResponseSpace(root)).toBe(404);
    expect(root.style.getPropertyValue('--da-transcript-response-space')).toBe('404px');
  });

  it('returns zero when there is no transcript scroller', () => {
    expect(findTranscriptScrollContainer(null)).toBeNull();
    expect(reserveTranscriptResponseSpace(document.createElement('div'))).toBe(0);
  });
});

describe('scrollTranscriptToResponseStart', () => {
  it('puts the latest assistant row at the top of the transcript', () => {
    const root = transcript();
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;

    expect(scrollTranscriptToResponseStart(root, { live: false, messageId: 'a2' })).toBe(true);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(scrollIntoView.mock.instances[0]).toBe(root.querySelector('[data-message-id="a2"]'));
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'start', behavior: 'auto' });
  });

  it('prefers the streaming live row while a reply is in flight', () => {
    const root = transcript();
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;

    expect(scrollTranscriptToResponseStart(root, { live: true, messageId: null })).toBe(true);
    expect(scrollIntoView.mock.instances[0]).toBe(root.querySelector('[data-as="chat-transcript-live"]'));
  });

  it('is a no-op when the target is not rendered', () => {
    const root = transcript();
    Element.prototype.scrollIntoView = vi.fn();

    expect(scrollTranscriptToResponseStart(root, { live: false, messageId: 'missing' })).toBe(false);
    expect(scrollTranscriptToResponseStart(null, { live: false, messageId: 'a2' })).toBe(false);
  });
});

describe('transcript anchor visibility', () => {
  const metrics = {
    rowTop: 40,
    scrollerTop: 40,
    contentHeight: 120,
    viewportHeight: 420,
    paddingTop: 16,
    paddingBottom: 16,
  };

  it('treats a reply that fits the viewport at the top as fully visible', () => {
    expect(computeTranscriptAnchorVisibility(metrics)).toEqual({ atTop: true, fits: true });
  });

  it('measures the fit against the padded viewport and drops atTop once scrolled past', () => {
    expect(computeTranscriptAnchorVisibility({ ...metrics, contentHeight: 388 })).toEqual({ atTop: true, fits: true });
    expect(computeTranscriptAnchorVisibility({ ...metrics, contentHeight: 420 })).toEqual({ atTop: true, fits: false });
    expect(computeTranscriptAnchorVisibility({ ...metrics, rowTop: 80 })).toEqual({ atTop: false, fits: true });
  });

  it('resolves the live row or a saved message row by id', () => {
    const root = transcript();
    expect(findTranscriptResponseRow(root, { live: true, messageId: null })).toBe(
      root.querySelector('[data-as="chat-transcript-live"]')
    );
    expect(findTranscriptResponseRow(root, { live: false, messageId: 'a2' })).toBe(
      root.querySelector('[data-message-id="a2"]')
    );
    expect(findTranscriptResponseRow(root, { live: false, messageId: 'missing' })).toBeNull();
    expect(findTranscriptResponseRow(root, { live: false, messageId: null })).toBeNull();
  });

  it('measures the anchored content height against the transcript viewport', () => {
    const root = transcript();
    const scroller = root.querySelector<HTMLElement>('[role="log"]')!;
    const liveContent = document.createElement('div');
    liveContent.textContent = 'streaming answer';
    const anchor = root.querySelector('[data-as="chat-transcript-live"]')!;
    anchor.classList.add('da-transcript-response-anchor');
    anchor.replaceChildren(liveContent);
    Object.defineProperty(scroller, 'clientHeight', { configurable: true, value: 420 });
    vi.spyOn(window, 'getComputedStyle').mockReturnValue({ paddingTop: '16px', paddingBottom: '16px' } as CSSStyleDeclaration);
    scroller.getBoundingClientRect = () => ({ top: 32, bottom: 452 }) as DOMRect;
    liveContent.getBoundingClientRect = () => ({ top: 40, height: 120, bottom: 160 }) as DOMRect;
    anchor.getBoundingClientRect = () => ({ top: 32, height: 420, bottom: 452 }) as DOMRect;

    expect(measureTranscriptAnchorVisibility(root, { live: true, messageId: null })).toEqual({ atTop: true, fits: true });
    expect(measureTranscriptAnchorVisibility(root, { live: false, messageId: 'missing' })).toBeNull();
  });
});
