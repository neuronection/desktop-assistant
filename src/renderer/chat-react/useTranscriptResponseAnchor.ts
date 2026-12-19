import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import {
  findTranscriptScrollContainer,
  reserveTranscriptResponseSpace,
  scrollTranscriptToResponseStart,
} from './transcriptScroll';

export interface UseTranscriptResponseAnchorOptions {
  transcriptRef: RefObject<HTMLDivElement | null>;
  live: boolean;
  generating: boolean;
  latestAssistantId: string | null;
  latestUserId: string | null;
  scopeKey?: string | null;
  autoScroll?: boolean;
}

export interface TranscriptResponseAnchorState {
  anchorMessageId: string | null;
  autoScrollActive: boolean;
}

export function useTranscriptResponseAnchor({
  transcriptRef,
  live,
  generating,
  latestAssistantId,
  latestUserId,
  scopeKey = null,
  autoScroll = false,
}: UseTranscriptResponseAnchorOptions): TranscriptResponseAnchorState {
  const [anchorMessageId, setAnchorMessageId] = useState<string | null>(null);
  const [holding, setHolding] = useState(false);
  const [followLive, setFollowLive] = useState(false);
  const followLiveRef = useRef(false);
  followLiveRef.current = followLive;
  const scopeRef = useRef(scopeKey);
  const previousLiveRef = useRef(false);
  const previousAssistantRef = useRef<string | null>(null);
  const latestAssistantRef = useRef<string | null>(latestAssistantId);
  latestAssistantRef.current = latestAssistantId;
  const awaitingAssistantRef = useRef(false);
  const responseAnchoredRef = useRef(false);
  const anchoredUserIdRef = useRef<string | null>(null);
  const holdPaddingRef = useRef<{ element: HTMLElement; padding: string } | null>(null);

  const restoreHoldPadding = useCallback((): void => {
    const held = holdPaddingRef.current;
    if (!held) {
      return;
    }
    held.element.style.paddingBottom = held.padding;
    holdPaddingRef.current = null;
  }, []);

  const applyHoldPadding = useCallback((root: HTMLElement | null): void => {
    const scroller = findTranscriptScrollContainer(root);
    if (!scroller || holdPaddingRef.current) {
      return;
    }
    holdPaddingRef.current = { element: scroller, padding: scroller.style.paddingBottom };
    scroller.style.paddingBottom = `${scroller.clientHeight + 32}px`;
  }, []);

  useLayoutEffect(() => {
    const root = transcriptRef.current;
    if (!root) {
      return undefined;
    }
    reserveTranscriptResponseSpace(root);
    const scroller = findTranscriptScrollContainer(root);
    if (!scroller || typeof ResizeObserver === 'undefined') {
      return undefined;
    }
    const observer = new ResizeObserver(() => reserveTranscriptResponseSpace(root));
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [transcriptRef, scopeKey]);

  useLayoutEffect(() => () => restoreHoldPadding(), [restoreHoldPadding]);

  useLayoutEffect(() => {
    if (scopeRef.current === scopeKey) {
      return;
    }
    scopeRef.current = scopeKey;
    previousLiveRef.current = false;
    awaitingAssistantRef.current = false;
    followLiveRef.current = false;
    responseAnchoredRef.current = false;
    anchoredUserIdRef.current = null;
    restoreHoldPadding();
    setAnchorMessageId(null);
    setHolding(false);
    setFollowLive(false);
  }, [scopeKey, restoreHoldPadding]);

  useLayoutEffect(() => {
    const root = transcriptRef.current;
    if (live) {
      if (previousLiveRef.current) {
        return;
      }
      previousLiveRef.current = true;
      previousAssistantRef.current = latestAssistantRef.current;
      awaitingAssistantRef.current = true;
      followLiveRef.current = false;
      responseAnchoredRef.current = false;
      anchoredUserIdRef.current = null;
      restoreHoldPadding();
      setAnchorMessageId(null);
      setHolding(false);
      setFollowLive(false);
      reserveTranscriptResponseSpace(root);
      return;
    }
    if (!previousLiveRef.current) {
      return;
    }
    previousLiveRef.current = false;
    responseAnchoredRef.current = false;
    anchoredUserIdRef.current = null;
    if (!awaitingAssistantRef.current) {
      return;
    }
    if (followLiveRef.current) {
      awaitingAssistantRef.current = false;
      restoreHoldPadding();
      setAnchorMessageId(null);
      setHolding(false);
      return;
    }
    const latest = latestAssistantRef.current;
    if (latest !== null && latest !== previousAssistantRef.current) {
      awaitingAssistantRef.current = false;
      restoreHoldPadding();
      reserveTranscriptResponseSpace(root);
      setAnchorMessageId(latest);
      setHolding(false);
      return;
    }
    applyHoldPadding(root);
    setHolding(true);
  }, [live, transcriptRef, scopeKey, applyHoldPadding, restoreHoldPadding]);

  useLayoutEffect(() => {
    if (!live || generating || responseAnchoredRef.current) {
      return;
    }
    const userId = latestUserId;
    if (userId === null || anchoredUserIdRef.current === userId) {
      return;
    }
    const root = transcriptRef.current;
    reserveTranscriptResponseSpace(root);
    if (scrollTranscriptToResponseStart(root, { live: false, messageId: userId })) {
      anchoredUserIdRef.current = userId;
    }
  }, [live, generating, latestUserId, transcriptRef]);

  useLayoutEffect(() => {
    if (!live || !generating || responseAnchoredRef.current) {
      return;
    }
    const root = transcriptRef.current;
    reserveTranscriptResponseSpace(root);
    if (scrollTranscriptToResponseStart(root, { live: true, messageId: null })) {
      responseAnchoredRef.current = true;
    }
  }, [live, generating, transcriptRef]);

  useLayoutEffect(() => {
    if (live || !awaitingAssistantRef.current || followLiveRef.current) {
      return;
    }
    if (latestAssistantId === null || latestAssistantId === previousAssistantRef.current) {
      return;
    }
    const root = transcriptRef.current;
    awaitingAssistantRef.current = false;
    restoreHoldPadding();
    reserveTranscriptResponseSpace(root);
    setAnchorMessageId(latestAssistantId);
    setHolding(false);
  }, [live, latestAssistantId, transcriptRef, restoreHoldPadding]);

  useLayoutEffect(() => {
    if (anchorMessageId === null) {
      return;
    }
    const root = transcriptRef.current;
    if (!root) {
      return;
    }
    restoreHoldPadding();
    reserveTranscriptResponseSpace(root);
    scrollTranscriptToResponseStart(root, { live: false, messageId: anchorMessageId });
  }, [anchorMessageId, transcriptRef, restoreHoldPadding]);

  useLayoutEffect(() => {
    if (!live || !autoScroll) {
      setFollowLive(false);
      return undefined;
    }
    const root = transcriptRef.current;
    const scroller = findTranscriptScrollContainer(root);
    const content =
      root?.querySelector<HTMLElement>('[data-as="chat-transcript-live"] .da-transcript-response-anchor > *') ?? null;
    if (!scroller || !content) {
      return undefined;
    }
    const update = (): void => {
      const next = scroller.clientHeight > 0 && content.getBoundingClientRect().height >= scroller.clientHeight;
      setFollowLive((previous) => (previous === next ? previous : next));
    };
    update();
    if (typeof ResizeObserver === 'undefined') {
      return undefined;
    }
    const observer = new ResizeObserver(update);
    observer.observe(content);
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [live, autoScroll, transcriptRef]);

  const autoScrollActive = autoScroll && (live ? followLive : !holding && anchorMessageId === null);

  return { anchorMessageId, autoScrollActive };
}
