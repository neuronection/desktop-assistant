import { useMemo, useRef, useState, type JSX } from 'react';
import { ActionMenu, type ActionMenuItem } from '@neuronection/assistant-ui/menu';
import type { ChatSessionView } from '@neuronection/assistant-ui/chat-session-list';
import { Copy, Download, Eraser, MoreHorizontal, Pencil, Trash2 } from 'lucide-react';
import { getLocale } from '@shared/i18n';
import { TEXT } from '@shared/constants/text';

export interface ConversationSessionListProps {
  sessions: ChatSessionView[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onRenameCommit: (id: string, title: string) => void;
  onDelete: (id: string) => void;
  onExport: (id: string) => void;
  onDuplicate?: (id: string) => void;
  onClear?: (id: string) => void;
}

type SessionBucket = 'today' | 'yesterday' | 'earlier';

function toDate(value: string | number | Date | undefined): Date | null {
  if (value === undefined || value === null) {
    return null;
  }
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function bucketOf(date: Date | null): SessionBucket {
  if (!date) {
    return 'earlier';
  }
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const time = date.getTime();
  if (time >= startToday) {
    return 'today';
  }
  if (time >= startToday - 86_400_000) {
    return 'yesterday';
  }
  return 'earlier';
}

function relativeTime(date: Date | null): string {
  if (!date) {
    return '';
  }
  const diffMs = date.getTime() - Date.now();
  const abs = Math.abs(diffMs);
  try {
    const formatter = new Intl.RelativeTimeFormat(getLocale(), { numeric: 'auto' });
    if (abs < 60_000) {
      return formatter.format(0, 'second');
    }
    if (abs < 3_600_000) {
      return formatter.format(Math.round(diffMs / 60_000), 'minute');
    }
    if (abs < 86_400_000) {
      return formatter.format(Math.round(diffMs / 3_600_000), 'hour');
    }
    if (abs < 7 * 86_400_000) {
      return formatter.format(Math.round(diffMs / 86_400_000), 'day');
    }
  } catch {
    // Fall through to the absolute date.
  }
  return date.toLocaleDateString(getLocale());
}

function bucketLabel(bucket: SessionBucket): string {
  switch (bucket) {
    case 'today':
      return TEXT.DESKTOP_SESSION_TODAY;
    case 'yesterday':
      return TEXT.DESKTOP_SESSION_YESTERDAY;
    default:
      return TEXT.DESKTOP_SESSION_EARLIER;
  }
}

export function ConversationSessionList({
  sessions,
  activeId,
  onSelect,
  onRenameCommit,
  onDelete,
  onExport,
  onDuplicate,
  onClear,
}: ConversationSessionListProps): JSX.Element {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const cancelRenameRef = useRef(false);

  const groups = useMemo(() => {
    const ordered = [...sessions].sort((a, b) => {
      const aTime = toDate(a.updatedAt)?.getTime() ?? 0;
      const bTime = toDate(b.updatedAt)?.getTime() ?? 0;
      return bTime - aTime;
    });
    const buckets: Record<SessionBucket, ChatSessionView[]> = { today: [], yesterday: [], earlier: [] };
    for (const session of ordered) {
      buckets[bucketOf(toDate(session.updatedAt))].push(session);
    }
    return (['today', 'yesterday', 'earlier'] as const)
      .filter((bucket) => buckets[bucket].length > 0)
      .map((bucket) => ({ bucket, label: bucketLabel(bucket), sessions: buckets[bucket] }));
  }, [sessions]);

  if (sessions.length === 0) {
    return <p className="px-2 py-3 text-xs text-[var(--as-muted-fg)]">{TEXT.DESKTOP_SESSION_EMPTY}</p>;
  }

  const beginRename = (session: ChatSessionView): void => {
    cancelRenameRef.current = false;
    window.setTimeout(() => {
      setDraftTitle(session.title);
      setEditingId(session.id);
    }, 0);
  };

  const commitRename = (id: string): void => {
    if (cancelRenameRef.current) {
      cancelRenameRef.current = false;
      return;
    }
    const title = draftTitle.trim();
    if (title) {
      onRenameCommit(id, title);
    }
    setEditingId(null);
  };

  return (
    <div role="list" aria-label={TEXT.DESKTOP_NAV_CHATS} className="da-session-rows">
      {groups.map((group) => (
        <div key={group.bucket}>
          <p className="da-session-group-label">{group.label}</p>
          {group.sessions.map((session) => {
            const isActive = session.id === activeId;
            const date = toDate(session.updatedAt);
            const isEditing = editingId === session.id;
            const actions: ActionMenuItem[] = [
              {
                key: 'rename',
                label: TEXT.DESKTOP_SESSION_RENAME,
                icon: Pencil,
                onSelect: () => beginRename(session),
              },
              ...(onDuplicate
                ? [
                    {
                      key: 'duplicate',
                      label: TEXT.CONVERSATION_DUPLICATE,
                      icon: Copy,
                      onSelect: () => onDuplicate(session.id),
                    } satisfies ActionMenuItem,
                  ]
                : []),
              {
                key: 'export',
                label: TEXT.DESKTOP_SESSION_EXPORT,
                icon: Download,
                onSelect: () => onExport(session.id),
              },
              ...(onClear
                ? [
                    {
                      key: 'clear',
                      label: TEXT.LAUNCHER_CLEAR_CONVERSATION,
                      icon: Eraser,
                      onSelect: () => onClear(session.id),
                    } satisfies ActionMenuItem,
                  ]
                : []),
              {
                key: 'delete',
                label: TEXT.DELETE_BUTTON,
                icon: Trash2,
                danger: true,
                onSelect: () => onDelete(session.id),
              },
            ];
            return (
              <div
                key={session.id}
                role="listitem"
                aria-current={isActive ? 'true' : undefined}
                data-active={isActive ? 'true' : undefined}
                className="da-session-row"
              >
                {isEditing ? (
                  <div className="da-session-main da-session-edit">
                    <input
                      autoFocus
                      value={draftTitle}
                      aria-label={TEXT.DESKTOP_SESSION_RENAME_INPUT}
                      onChange={(event) => setDraftTitle(event.target.value)}
                      onKeyDown={(event) => {
                        event.stopPropagation();
                        if (event.key === 'Enter') {
                          event.preventDefault();
                          commitRename(session.id);
                        } else if (event.key === 'Escape') {
                          event.preventDefault();
                          cancelRenameRef.current = true;
                          setEditingId(null);
                        }
                      }}
                      onBlur={() => commitRename(session.id)}
                    />
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      className="da-session-main"
                      onClick={() => onSelect(session.id)}
                    >
                      <span className="da-session-title" title={session.title}>
                        {session.title}
                      </span>
                      {date && <span className="da-session-time">{relativeTime(date)}</span>}
                    </button>
                    <ActionMenu
                      label={TEXT.DESKTOP_SESSION_ACTIONS}
                      trigger={<MoreHorizontal className="h-4 w-4" aria-hidden />}
                      items={actions}
                      align="end"
                      triggerClassName="da-session-menu-trigger"
                    />
                  </>
                )}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
