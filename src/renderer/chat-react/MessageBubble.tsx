import { useCallback, useState, type JSX, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import { ChatMessage } from '@neuronection/assistant-ui/chat-message';
import type { ChatMessageView } from '@neuronection/assistant-ui/chat-core';
import { ActionMenu, type ActionMenuItem } from '@neuronection/assistant-ui/menu';
import { ContextMenu, type ContextMenuEntry } from '@neuronection/assistant-ui/context-menu';
import { Copy, MoreHorizontal, Pencil, RotateCcw, Volume2 } from 'lucide-react';
import { NotificationService } from '@renderer/services/NotificationService';
import { TEXT, interpolate } from '@shared/constants/text';

export interface MessageBubbleProps {
  message: ChatMessageView;
  compact?: boolean;
  /** App-specific body (run cards); defaults to the message markdown. */
  content?: ReactNode;
  attachments?: ReactNode;
  children?: ReactNode;
  onEdit?: (messageId: string, content: string) => void;
  onRegenerate?: (userMessageId: string) => void;
  onSelectVariant?: (messageId: string) => void;
  speechState?: 'idle' | 'loading' | 'speaking' | 'paused';
  onSpeak?: (text: string) => void;
}

/**
 * Composes the library ChatMessage with the app's edit/regenerate/select
 * intents. State stays here; persistence and turn dispatch stay in
 * useChatSession/main.
 */
export function MessageBubble({
  message,
  compact,
  content,
  attachments,
  children,
  onEdit,
  onRegenerate,
  onSelectVariant,
  speechState = 'idle',
  onSpeak,
}: MessageBubbleProps): JSX.Element {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
  const isUser = message.role === 'user';
  const startEdit = (): void => {
    setDraft(message.content);
    setEditing(true);
  };
  const submitEdit = (): void => {
    const content = draft.trim();
    if (content && onEdit) {
      onEdit(message.id, content);
    }
    setEditing(false);
  };

  const copyMessage = useCallback(async (): Promise<void> => {
    try {
      if (typeof window.electronAPI?.writeToClipboard === 'function') {
        const ok = await window.electronAPI.writeToClipboard(message.content);
        if (!ok) {
          throw new Error(TEXT.VIEWER_ACTION_FAILED);
        }
      } else {
        await navigator.clipboard.writeText(message.content);
      }
      NotificationService.showSuccess(TEXT.VIEWER_COPIED);
    } catch (error) {
      NotificationService.showError(error instanceof Error && error.message ? error.message : TEXT.VIEWER_ACTION_FAILED);
    }
  }, [message.content]);

  const actions: ActionMenuItem[] = [];
  if (!editing) {
    if (message.content) {
      actions.push({
        key: 'copy',
        label: TEXT.COPY_BUTTON,
        icon: Copy,
        onSelect: () => void copyMessage(),
      });
    }
    if (isUser && onEdit) {
      actions.push({
        key: 'edit',
        label: TEXT.CHAT_EDIT_MESSAGE,
        icon: Pencil,
        onSelect: startEdit,
      });
    }
    if (!isUser) {
      if (onSpeak && message.content) {
        actions.push({
          key: 'speak',
          label: TEXT.SPEECH_SPEAK_REPLY,
          icon: Volume2,
          pending: speechState === 'loading',
          disabled: speechState === 'loading',
          onSelect: () => onSpeak(message.content),
        });
      }
      if (onRegenerate && message.parentId) {
        actions.push({
          key: 'regenerate',
          label: TEXT.CHAT_REGENERATE,
          icon: RotateCcw,
          onSelect: () => onRegenerate(message.parentId as string),
        });
      }
    }
  }

  const contextItems: ContextMenuEntry[] = actions.map((action) => ({
    key: action.key,
    label: action.label,
    icon: action.icon,
    onSelect: action.onSelect,
    disabled: action.disabled || action.pending ? true : undefined,
  }));

  const onContextMenu = (event: ReactMouseEvent<HTMLDivElement>): void => {
    if (editing || actions.length === 0) {
      return;
    }
    const selection = window.getSelection?.()?.toString().trim() ?? '';
    if (selection.length > 0) {
      return;
    }
    const target = event.target as HTMLElement | null;
    if (target?.closest('button, a, input, textarea, [contenteditable="true"]')) {
      return;
    }
    event.preventDefault();
    setContextMenu({ x: event.clientX, y: event.clientY });
  };

  const meta =
    actions.length > 0 && !editing ? (
      <div data-as="chat-message-actions" className="flex items-center gap-0.5">
        <ActionMenu
          label={TEXT.CHAT_MESSAGE_ACTIONS}
          trigger={<MoreHorizontal className="size-3.5" aria-hidden />}
          items={actions}
          align={isUser ? 'end' : 'start'}
          triggerClassName="da-message-actions-trigger"
        />
      </div>
    ) : undefined;

  return (
    <>
      <div className="contents" onContextMenu={onContextMenu}>
        <ChatMessage
          role={message.role}
          content={content ?? message.content}
          status={message.status}
          compact={compact}
          attachments={attachments}
          meta={meta}
          variants={message.variants}
          onSelectVariant={onSelectVariant}
          editing={
            editing
              ? {
                  value: draft,
                  onValueChange: setDraft,
                  onSubmit: submitEdit,
                  onCancel: () => setEditing(false),
                  submitDisabled: draft.trim().length === 0,
                }
              : false
          }
          labels={{
            edit: TEXT.CHAT_EDIT_MESSAGE,
            regenerate: TEXT.CHAT_REGENERATE,
            save: TEXT.CHAT_SAVE_RESEND,
            cancel: TEXT.CHAT_CANCEL_EDIT,
            ariaLabel: TEXT.CHAT_EDIT_MESSAGE,
            variantOf: (index, count) => interpolate(TEXT.CHAT_VARIANT_OF, { index, count }),
            previous: TEXT.CHAT_PREVIOUS_VARIANT,
            next: TEXT.CHAT_NEXT_VARIANT,
          }}
        >
          {children}
        </ChatMessage>
      </div>
      {contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          items={contextItems}
          onClose={() => setContextMenu(null)}
        />
      )}
    </>
  );
}
