export interface TranscriptResponseTarget {
  live: boolean;
  messageId: string | null;
}

export function findTranscriptScrollContainer(root: HTMLElement | null): HTMLElement | null {
  if (!root) {
    return null;
  }
  if (root.getAttribute('role') === 'log') {
    return root;
  }
  return root.querySelector<HTMLElement>('[role="log"]');
}

export function reserveTranscriptResponseSpace(root: HTMLElement | null): number {
  const scroller = findTranscriptScrollContainer(root);
  if (!root || !scroller) {
    return 0;
  }
  const paddingBottom = Number.parseFloat(window.getComputedStyle(scroller).paddingBottom) || 0;
  const space = Math.max(0, scroller.clientHeight - paddingBottom);
  root.style.setProperty('--da-transcript-response-space', `${space}px`);
  return space;
}

/** Put the start of the latest reply at the top of the transcript viewport.
 * Instant (not smooth) so reduced-motion users get the same stable result. */
export function scrollTranscriptToResponseStart(
  root: HTMLElement | null,
  target: TranscriptResponseTarget
): boolean {
  if (!root) {
    return false;
  }
  const row = target.live
    ? root.querySelector<HTMLElement>('[data-as="chat-transcript-live"]')
    : target.messageId !== null
      ? Array.from(root.querySelectorAll<HTMLElement>('[data-message-id]')).find(
          (candidate) => candidate.getAttribute('data-message-id') === target.messageId
        ) ?? null
      : null;
  if (!row) {
    return false;
  }
  row.scrollIntoView({ block: 'start', behavior: 'auto' });
  return true;
}
