// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { useRef } from 'react';
import { cleanup, render, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { useTranscriptResponseAnchor } from '@renderer/chat-react/useTranscriptResponseAnchor';

function Harness({
  live,
  generating = false,
  latestAssistantId,
  latestUserId = 'u1',
  scopeKey = 'conv-1',
  autoScroll = false,
}: {
  live: boolean;
  generating?: boolean;
  latestAssistantId: string | null;
  latestUserId?: string | null;
  scopeKey?: string;
  autoScroll?: boolean;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const anchor = useTranscriptResponseAnchor({
    transcriptRef: ref,
    live,
    generating,
    latestAssistantId,
    latestUserId,
    scopeKey,
    autoScroll,
  });
  return (
    <div ref={ref} data-as="chat-transcript" data-auto-scroll={String(anchor.autoScrollActive)}>
      <div role="log" style={{ paddingBottom: '16px' }}>
        {latestAssistantId !== null && (
          <div data-message-id={latestAssistantId}>
            <div className={anchor.anchorMessageId === latestAssistantId ? 'da-transcript-response-anchor' : undefined}>
              answer {latestAssistantId}
            </div>
          </div>
        )}
        {latestUserId !== null && <div data-message-id={latestUserId}>user {latestUserId}</div>}
        {live && (
          <div data-as="chat-transcript-live">
            <div className="da-transcript-response-anchor">
              <div>streaming answer</div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('useTranscriptResponseAnchor', () => {
  it('starts from the latest user message, then anchors the reply once generation begins', () => {
    const clientHeight = vi
      .spyOn(HTMLElement.prototype, 'clientHeight', 'get')
      .mockImplementation(function (this: HTMLElement) {
        return this.getAttribute('role') === 'log' ? 420 : 0;
      });
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;

    const { rerender } = render(<Harness live={false} latestAssistantId="a1" />);
    const root = document.querySelector<HTMLElement>('[data-as="chat-transcript"]')!;
    const scroller = root.querySelector<HTMLElement>('[role="log"]')!;
    expect(root.style.getPropertyValue('--da-transcript-response-space')).toBe('404px');

    scrollIntoView.mockClear();
    rerender(<Harness live latestAssistantId="a1" />);
    expect(scrollIntoView.mock.instances[0]).toBe(root.querySelector('[data-message-id="u1"]'));
    expect(root.querySelector('[data-as="chat-transcript-live"] .da-transcript-response-anchor')).toBeTruthy();
    expect(scroller.style.paddingBottom).toBe('16px');

    scrollIntoView.mockClear();
    rerender(<Harness live generating latestAssistantId="a1" />);
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'start', behavior: 'auto' });
    expect(scrollIntoView.mock.instances[0]).toBe(root.querySelector('[data-as="chat-transcript-live"]'));
    expect(clientHeight).toHaveBeenCalled();
  });

  it('keeps the position while the live row hands off to the saved assistant reply', async () => {
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.getAttribute('role') === 'log' ? 420 : 0;
    });
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;

    const { rerender } = render(<Harness live={false} latestAssistantId="a1" />);
    const root = document.querySelector<HTMLElement>('[data-as="chat-transcript"]')!;
    const scroller = root.querySelector<HTMLElement>('[role="log"]')!;

    rerender(<Harness live generating latestAssistantId="a1" />);
    rerender(<Harness live={false} latestAssistantId="a1" />);
    expect(scroller.style.paddingBottom).toBe('452px');
    expect(root.querySelector('[data-message-id="a1"] .da-transcript-response-anchor')).toBeNull();

    rerender(<Harness live={false} latestAssistantId="a2" />);
    await waitFor(() =>
      expect(root.querySelector('[data-message-id="a2"] .da-transcript-response-anchor')).toBeTruthy()
    );
    expect(scroller.style.paddingBottom).toBe('16px');
    expect(scrollIntoView.mock.instances.at(-1)).toBe(root.querySelector('[data-message-id="a2"]'));
  });

  it('keeps auto-scroll off until the live reply fills the viewport', async () => {
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.getAttribute('role') === 'log' ? 420 : 0;
    });
    Element.prototype.scrollIntoView = vi.fn();

    const { rerender } = render(<Harness live={false} latestAssistantId="a1" autoScroll />);
    const root = document.querySelector<HTMLElement>('[data-as="chat-transcript"]')!;
    expect(root.getAttribute('data-auto-scroll')).toBe('true');

    rerender(<Harness live generating latestAssistantId="a1" autoScroll />);
    expect(root.getAttribute('data-auto-scroll')).toBe('false');
  });
});

describe('anchored reply chrome', () => {
  it('suppresses the library top fade and jump pill while the anchored reply is fully visible', () => {
    const css = readFileSync(resolve(__dirname, '../src/renderer/styles/chat-app.css'), 'utf8');
    expect(css).toMatch(
      /\[data-transcript-anchor-top='true'\] \[data-as='chat-transcript'\]\[data-fade-top='true'\] > \[role='log'\]\s*\{[^}]*mask-image:\s*none/s
    );
    expect(css).toMatch(
      /\[data-transcript-anchor-fits='true'\] \[data-as='chat-transcript'\] > button\.left-0\s*\{[^}]*display:\s*none/s
    );
  });
});
