import { useCallback, useEffect, useMemo, useState, type JSX, type KeyboardEvent, type RefObject } from 'react';
import { Search, SquarePen, X } from 'lucide-react';
import type { ChatSessionView } from '@neuronection/assistant-ui/chat-session-list';
import { searchScore } from '@neuronection/assistant-ui/fuzzy';
import type { MessageSearchHit } from '@shared/messageSearch';
import { TEXT, interpolate } from '@shared/constants/text';

export interface ConversationSearchProps {
  query: string;
  onQueryChange: (query: string) => void;
  conversations: ChatSessionView[];
  onSelectSession: (id: string) => void;
  inputRef: RefObject<HTMLInputElement | null>;
  onNewConversation?: () => void;
  includeMessageSearch?: boolean;
}

type ResultItem =
  | { kind: 'conversation'; id: string; title: string }
  | { kind: 'message'; hit: MessageSearchHit };

export function ConversationSearch({
  query,
  onQueryChange,
  conversations,
  onSelectSession,
  inputRef,
  onNewConversation,
  includeMessageSearch = true,
}: ConversationSearchProps): JSX.Element {
  const [messageHits, setMessageHits] = useState<MessageSearchHit[]>([]);
  const [messageSearching, setMessageSearching] = useState(false);
  const [messageError, setMessageError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [selectedIndex, setSelectedIndex] = useState(0);

  const trimmed = query.trim();
  const searchLabel = includeMessageSearch ? TEXT.DESKTOP_SEARCH_LABEL : TEXT.DESKTOP_SESSION_SEARCH;
  const searchPlaceholder = includeMessageSearch ? TEXT.DESKTOP_SEARCH_PLACEHOLDER : TEXT.DESKTOP_SESSION_SEARCH_PLACEHOLDER;

  useEffect(() => {
    if (!includeMessageSearch || trimmed.length < 2) {
      setMessageHits([]);
      setMessageError(null);
      setMessageSearching(false);
      return undefined;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      setMessageSearching(true);
      setMessageError(null);
      if (typeof window.electronAPI?.searchMessagesByContent !== 'function') {
        setMessageHits([]);
        setMessageSearching(false);
        return;
      }
      window.electronAPI
        .searchMessagesByContent(trimmed)
        .then((hits) => {
          if (cancelled) {
            return;
          }
          setMessageHits(hits);
          setMessageSearching(false);
        })
        .catch((cause: Error) => {
          if (cancelled) {
            return;
          }
          setMessageError(cause.message);
          setMessageHits([]);
          setMessageSearching(false);
        });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [trimmed, retry, includeMessageSearch]);

  const filteredConversations = useMemo(() => {
    if (!trimmed) {
      return [];
    }
    return conversations
      .map((conversation) => ({
        conversation,
        score: searchScore(trimmed, conversation.title),
      }))
      .filter((row): row is { conversation: ChatSessionView; score: number } => row.score !== null)
      .sort((a, b) => b.score - a.score || a.conversation.title.localeCompare(b.conversation.title));
  }, [conversations, trimmed]);

  const results: ResultItem[] = useMemo(
    () => [
      ...filteredConversations.map(({ conversation }) => ({
        kind: 'conversation' as const,
        id: conversation.id,
        title: conversation.title,
      })),
      ...(trimmed.length >= 2 ? messageHits.map((hit) => ({ kind: 'message' as const, hit })) : []),
    ],
    [filteredConversations, messageHits, trimmed]
  );

  useEffect(() => {
    setSelectedIndex(0);
  }, [trimmed, messageHits]);

  const openResult = useCallback(
    (item: ResultItem): void => {
      onSelectSession(item.kind === 'conversation' ? item.id : item.hit.conversationId);
      onQueryChange('');
    },
    [onQueryChange, onSelectSession]
  );

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (query) {
        onQueryChange('');
      } else {
        event.currentTarget.blur();
      }
      return;
    }
    if (results.length === 0) {
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setSelectedIndex((index) => Math.min(index + 1, results.length - 1));
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      setSelectedIndex((index) => Math.max(index - 1, 0));
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      const item = results[selectedIndex];
      if (item) {
        openResult(item);
      }
    }
  };

  const total = results.length;
  const announce = trimmed && !messageSearching
    ? interpolate(TEXT.DESKTOP_SEARCH_RESULTS, { count: total })
    : '';
  let resultIndex = -1;
  const renderResult = (item: ResultItem, key: string): JSX.Element => {
    resultIndex += 1;
    const index = resultIndex;
    const selected = index === selectedIndex;
    return (
      <li key={key}>
        <button
          type="button"
          data-search-result={index}
          data-selected={selected ? 'true' : undefined}
          className="da-desktop-search-result"
          onMouseEnter={() => setSelectedIndex(index)}
          onClick={() => openResult(item)}
        >
          {item.kind === 'conversation' ? (
            <span className="block truncate text-[13px]">{item.title}</span>
          ) : (
            <>
              <span className="block truncate text-[13px] font-medium">{item.hit.conversationTitle}</span>
              <span className="block truncate text-[11px] text-[var(--as-muted-fg)]">{item.hit.snippet}</span>
            </>
          )}
        </button>
      </li>
    );
  };

  return (
    <div className="da-desktop-search" data-no-drag>
      <div className="da-desktop-search-top">
        <div className="da-desktop-search-field">
          <Search className="h-3.5 w-3.5 shrink-0 text-[var(--as-muted-fg)]" aria-hidden />
          <input
            ref={inputRef}
            type="search"
            role="searchbox"
            aria-label={searchLabel}
            placeholder={searchPlaceholder}
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            onKeyDown={onKeyDown}
            className="min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-[var(--as-muted-fg)]"
          />
          {query && (
            <button
              type="button"
              className="da-desktop-icon-button-sm"
              aria-label={TEXT.DESKTOP_SEARCH_CLEAR}
              title={TEXT.DESKTOP_SEARCH_CLEAR}
              onClick={() => {
                onQueryChange('');
                inputRef.current?.focus();
              }}
            >
              <X className="h-3.5 w-3.5" aria-hidden />
            </button>
          )}
        </div>
        {onNewConversation && (
          <button
            type="button"
            className="da-sidebar-new-chat-icon"
            title={TEXT.DESKTOP_NEW_CHAT}
            aria-label={TEXT.DESKTOP_NEW_CHAT}
            onClick={onNewConversation}
          >
            <SquarePen className="h-4 w-4" aria-hidden />
          </button>
        )}
      </div>
      <div className="da-sr-only" aria-live="polite">
        {announce}
      </div>
      {trimmed && (
        <div className="da-desktop-search-panel">
          {total === 0 && !messageSearching && !messageError ? (
            <p className="px-2 py-3 text-center text-xs text-[var(--as-muted-fg)]">{TEXT.DESKTOP_SEARCH_NO_MATCHES}</p>
          ) : (
            <>
              {filteredConversations.length > 0 && (
                <section className="da-desktop-search-group" aria-label={TEXT.DESKTOP_SEARCH_CONVERSATIONS}>
                  <h2 className="da-desktop-search-heading">{TEXT.DESKTOP_SEARCH_CONVERSATIONS}</h2>
                  <ul className="space-y-0.5">
                    {filteredConversations.map(({ conversation }) =>
                      renderResult({ kind: 'conversation', id: conversation.id, title: conversation.title }, `c-${conversation.id}`)
                    )}
                  </ul>
                </section>
              )}
              {includeMessageSearch && trimmed.length >= 2 && (
                <section className="da-desktop-search-group" aria-label={TEXT.DESKTOP_SEARCH_MESSAGES_GROUP}>
                  <h2 className="da-desktop-search-heading">{TEXT.DESKTOP_SEARCH_MESSAGES_GROUP}</h2>
                  {messageError ? (
                    <div role="alert" className="space-y-1 px-2 py-1 text-xs text-[var(--as-danger)]">
                      <p>{messageError}</p>
                      <button
                        type="button"
                        className="font-medium text-[var(--as-primary)] underline-offset-2 hover:underline"
                        onClick={() => setRetry((count) => count + 1)}
                      >
                        {TEXT.DESKTOP_SEARCH_RETRY}
                      </button>
                    </div>
                  ) : messageSearching && messageHits.length === 0 ? (
                    <p className="px-2 py-1 text-xs text-[var(--as-muted-fg)]">{TEXT.SEARCH_MESSAGES_RUNNING}</p>
                  ) : messageHits.length === 0 ? (
                    <p className="px-2 py-1 text-xs text-[var(--as-muted-fg)]">{TEXT.SEARCH_MESSAGES_EMPTY}</p>
                  ) : (
                    <ul className="space-y-0.5">
                      {messageHits.map((hit) => renderResult({ kind: 'message', hit }, `m-${hit.id}`))}
                    </ul>
                  )}
                </section>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
