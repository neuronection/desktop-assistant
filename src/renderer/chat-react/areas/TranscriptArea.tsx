import { useLayoutEffect, useState, type JSX, type ReactNode, type RefObject } from 'react';
import { ChatMessage } from '@neuronection/assistant-ui/chat-message';
import { ChatTranscript } from '@neuronection/assistant-ui/chat-transcript';
import { MarkdownSurface } from '@neuronection/assistant-ui/chat-markdown';
import type { ChatMessageView } from '@neuronection/assistant-ui/chat-core';
import { ArtifactChips } from '../ArtifactChips';
import { MessageAttachments } from '../MessageAttachments';
import { StreamedContent } from '../StreamedContent';
import { MessageBubble } from '../MessageBubble';
import { PersonaTurnChip } from '../PersonaHeaderIdentity';
import { MiniAppRunCard } from '../MiniAppRunCard';
import { TraceTimeline, ExpandableTraceMeta } from '../TraceTimeline';
import { SCROLL_STICK_THRESHOLD_PX } from '../launcherLayout';
import { useTranscriptResponseAnchor } from '../useTranscriptResponseAnchor';
import {
  findTranscriptResponseRow,
  findTranscriptScrollContainer,
  measureTranscriptAnchorVisibility,
  transcriptAnchorContent,
  type TranscriptAnchorVisibility,
} from '../transcriptScroll';
import type { TurnTraceSnapshot } from '../turnTraceStore';
import type { TurnMetadata } from '@shared/schema/turnMetadata';
import { TEXT } from '@shared/constants/text';

export type TranscriptAreaVariant = 'expanded' | 'desktop';

export interface TranscriptAreaProps {
  variant?: TranscriptAreaVariant;
  transcriptRef: RefObject<HTMLDivElement | null>;
  messages: ChatMessageView[];
  autoScroll: boolean;
  scopeKey?: string | null;
  liveView: ChatMessageView | null;
  generating?: boolean;
  trace: TurnTraceSnapshot;
  traceDetails: boolean | undefined;
  onEdit: (messageId: string, content: string) => void;
  onRegenerate: (userMessageId: string) => void;
  onSelectVariant: (messageId: string) => void;
  personaEnabled?: boolean;
  personaCurrentId?: string | null;
  onOpenRunReport?: (packId: string, runId: string) => void;
  speechState?: 'idle' | 'loading' | 'speaking' | 'paused';
  onSpeak?: (text: string) => void;
  emptyState?: ReactNode;
}

export function TranscriptArea({
  variant = 'expanded',
  transcriptRef,
  messages,
  autoScroll,
  scopeKey,
  liveView,
  generating = false,
  trace,
  traceDetails,
  onEdit,
  onRegenerate,
  onSelectVariant,
  personaEnabled,
  personaCurrentId,
  onOpenRunReport,
  speechState = 'idle',
  onSpeak,
  emptyState,
}: TranscriptAreaProps): JSX.Element {
  const isExpanded = variant === 'expanded';
  let latestAssistantId: string | null = null;
  let latestUserId: string | null = null;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (latestAssistantId === null && messages[index].role === 'assistant') {
      latestAssistantId = messages[index].id ?? null;
    }
    if (latestUserId === null && messages[index].role === 'user') {
      latestUserId = messages[index].id ?? null;
    }
    if (latestAssistantId !== null && latestUserId !== null) {
      break;
    }
  }
  const anchor = useTranscriptResponseAnchor({
    transcriptRef,
    live: liveView !== null,
    generating,
    latestAssistantId,
    latestUserId,
    scopeKey,
    autoScroll,
  });
  const [anchorVisibility, setAnchorVisibility] = useState<TranscriptAnchorVisibility | null>(null);

  useLayoutEffect(() => {
    const target = liveView !== null
      ? { live: true, messageId: null as string | null }
      : anchor.anchorMessageId !== null
        ? { live: false, messageId: anchor.anchorMessageId }
        : null;
    if (!target) {
      setAnchorVisibility(null);
      return undefined;
    }
    const root = transcriptRef.current;
    const update = (): void => {
      const next = measureTranscriptAnchorVisibility(root, target);
      setAnchorVisibility((previous) =>
        previous && next && previous.atTop === next.atTop && previous.fits === next.fits ? previous : next
      );
    };
    update();
    const scroller = findTranscriptScrollContainer(root);
    const row = findTranscriptResponseRow(root, target);
    const content = transcriptAnchorContent(row);
    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== 'undefined' && scroller && content) {
      observer = new ResizeObserver(update);
      observer.observe(scroller);
      observer.observe(content);
    }
    scroller?.addEventListener('scroll', update, { passive: true });
    return () => {
      observer?.disconnect();
      scroller?.removeEventListener('scroll', update);
    };
  }, [transcriptRef, liveView, anchor.anchorMessageId]);

  return (
    <div
      data-no-drag
      className="contents"
      data-transcript-anchor-top={anchorVisibility?.atTop ? 'true' : undefined}
      data-transcript-anchor-fits={anchorVisibility?.fits ? 'true' : undefined}
    >
      <ChatTranscript
        ref={transcriptRef}
        autoScroll={anchor.autoScrollActive}
        labels={{ scrollToBottom: TEXT.TRANSCRIPT_SCROLL_LATEST }}
        scrollThresholdPx={SCROLL_STICK_THRESHOLD_PX}
        items={messages}
        renderItem={(message, index) => {
          const runMeta = (message.meta as unknown as TurnMetadata | undefined)?.miniAppRun;
          const anchored = message.id !== undefined && message.id === anchor.anchorMessageId;
          return (
            <div key={message.id ?? index} className={anchored ? 'da-transcript-response-anchor' : undefined}>
              <MessageBubble
                message={message}
                compact={isExpanded}
                content={
                  runMeta ? (
                    <MiniAppRunCard
                      run={runMeta}
                      onOpenDetails={(runId, packId) =>
                        onOpenRunReport
                          ? onOpenRunReport(packId, runId)
                          : void window.electronAPI.onSettingsOpen({ tab: 'apps', miniAppsReportPackId: packId, miniAppsReportRunId: runId })
                      }
                      className="mt-0.5"
                    />
                  ) : (
                    <MarkdownSurface value={message.content} />
                  )
                }
                attachments={message.attachments?.length ? <MessageAttachments attachments={message.attachments} /> : undefined}
                onEdit={onEdit}
                onRegenerate={onRegenerate}
                onSelectVariant={onSelectVariant}
                speechState={speechState}
                onSpeak={onSpeak}
              >
                {message.role === 'assistant' ? (
                  <>
                    {personaEnabled && (
                      <PersonaTurnChip
                        attribution={(message.meta as unknown as TurnMetadata | undefined)?.persona}
                        currentId={personaCurrentId ?? null}
                        className="mt-1"
                      />
                    )}
                    {traceDetails ? (
                      <TraceTimeline meta={message.meta as unknown as TurnMetadata | undefined} className="mt-1" />
                    ) : (
                      <ExpandableTraceMeta meta={message.meta as unknown as TurnMetadata | undefined} className="mt-1" />
                    )}
                    {!runMeta && (
                      <ArtifactChips
                        artifacts={(message.meta as unknown as TurnMetadata | undefined)?.artifacts ?? []}
                        className="mt-1"
                      />
                    )}
                  </>
                ) : undefined}
              </MessageBubble>
            </div>
          );
        }}
        live={
          liveView ? (
            <div className="da-transcript-response-anchor">
              <ChatMessage role="assistant" content={<StreamedContent value={liveView.content} streaming={true} />} status="streaming" compact={isExpanded}>
                {traceDetails ? (
                  <TraceTimeline meta={{ outcome: 'ok', steps: trace.steps }} startedAt={trace.startedAt} className="mt-1" />
                ) : undefined}
                <ArtifactChips artifacts={trace.artifacts} className="mt-1" />
              </ChatMessage>
            </div>
          ) : undefined
        }
        emptyState={emptyState}
      />
    </div>
  );
}
