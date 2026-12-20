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

export function findTranscriptResponseRow(
  root: HTMLElement | null,
  target: TranscriptResponseTarget
): HTMLElement | null {
  if (!root) {
    return null;
  }
  if (target.live) {
    return root.querySelector<HTMLElement>('[data-as="chat-transcript-live"]');
  }
  if (target.messageId === null) {
    return null;
  }
  return (
    Array.from(root.querySelectorAll<HTMLElement>('[data-message-id]')).find(
      (candidate) => candidate.getAttribute('data-message-id') === target.messageId
    ) ?? null
  );
}

/** Put the start of the latest reply at the top of the transcript viewport.
 * Instant (not smooth) so reduced-motion users get the same stable result. */
export function scrollTranscriptToResponseStart(
  root: HTMLElement | null,
  target: TranscriptResponseTarget
): boolean {
  const row = findTranscriptResponseRow(root, target);
  if (!row) {
    return false;
  }
  row.scrollIntoView({ block: 'start', behavior: 'auto' });
  return true;
}

export interface TranscriptAnchorVisibility {
  atTop: boolean;
  fits: boolean;
}

export interface TranscriptAnchorMetrics {
  rowTop: number;
  scrollerTop: number;
  contentHeight: number;
  viewportHeight: number;
  paddingTop: number;
  paddingBottom: number;
}

const ANCHOR_TOP_TOLERANCE_PX = 2;
const ANCHOR_FIT_TOLERANCE_PX = 1;

/** A response anchor reserves a viewport of space below the latest reply so
 * its first line can sit at the top. While that reply starts at the top and
 * fits entirely in the viewport the reserved space is synthetic, not hidden
 * messages: the top fade and jump-to-latest pill must stay out of the way. */
export function computeTranscriptAnchorVisibility(
  metrics: TranscriptAnchorMetrics
): TranscriptAnchorVisibility {
  const available = Math.max(0, metrics.viewportHeight - metrics.paddingTop - metrics.paddingBottom);
  return {
    atTop: Math.abs(metrics.rowTop - metrics.scrollerTop) <= ANCHOR_TOP_TOLERANCE_PX,
    fits: metrics.contentHeight <= available + ANCHOR_FIT_TOLERANCE_PX,
  };
}

export function transcriptAnchorContent(row: HTMLElement | null): HTMLElement | null {
  const anchor = row?.matches('.da-transcript-response-anchor')
    ? row
    : row?.querySelector<HTMLElement>('.da-transcript-response-anchor') ?? null;
  const firstChild = anchor?.firstElementChild;
  if (firstChild instanceof HTMLElement) {
    return firstChild;
  }
  return anchor ?? row;
}

export function measureTranscriptAnchorVisibility(
  root: HTMLElement | null,
  target: TranscriptResponseTarget
): TranscriptAnchorVisibility | null {
  const scroller = findTranscriptScrollContainer(root);
  const row = findTranscriptResponseRow(root, target);
  const content = transcriptAnchorContent(row);
  if (!root || !scroller || !row || !content) {
    return null;
  }
  const style = window.getComputedStyle(scroller);
  return computeTranscriptAnchorVisibility({
    rowTop: row.getBoundingClientRect().top,
    scrollerTop: scroller.getBoundingClientRect().top,
    contentHeight: content.getBoundingClientRect().height,
    viewportHeight: scroller.clientHeight,
    paddingTop: Number.parseFloat(style.paddingTop) || 0,
    paddingBottom: Number.parseFloat(style.paddingBottom) || 0,
  });
}
