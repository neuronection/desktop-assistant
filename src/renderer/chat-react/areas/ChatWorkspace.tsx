import type { CSSProperties, DragEvent, JSX, MouseEvent, PointerEventHandler, ReactNode } from 'react';
import { ChatPanel } from '@neuronection/assistant-ui/chat-panel';
import { TEXT } from '@shared/constants/text';
import { SelectionContextMenu } from '@renderer/shared/SelectionContextMenu';

export type ChatWorkspaceVariant = 'desktop' | 'expanded';

export interface ChatWorkspaceProps {
  variant: ChatWorkspaceVariant;
  sidebarVisible: boolean;
  sidebarCollapsed?: boolean;
  sidebar: ReactNode;
  topbar: ReactNode;
  transcript: ReactNode;
  composer: ReactNode;
  inspectorVisible?: boolean;
  inspector?: ReactNode;
  onCloseInspector?: () => void;
  dragOver?: boolean;
  onDragOver?: (event: DragEvent<HTMLDivElement>) => void;
  onDragLeave?: (event: DragEvent<HTMLDivElement>) => void;
  onDrop?: (event: DragEvent<HTMLDivElement>) => void;
  onPointerDown?: PointerEventHandler<HTMLElement>;
  onDoubleClick?: (event: MouseEvent<HTMLElement>) => void;
  overlays?: ReactNode;
  selectionTranslationTarget?: string | null;
  onInsertSelectionText?: (text: string) => void;
}

export function ChatWorkspace({
  variant,
  sidebarVisible,
  sidebarCollapsed = false,
  sidebar,
  topbar,
  transcript,
  composer,
  inspectorVisible = false,
  inspector,
  onCloseInspector,
  dragOver = false,
  onDragOver,
  onDragLeave,
  onDrop,
  onPointerDown,
  onDoubleClick,
  overlays,
  selectionTranslationTarget,
  onInsertSelectionText,
}: ChatWorkspaceProps): JSX.Element {
  const isDesktop = variant === 'desktop';
  return (
    <div
      className={`${isDesktop ? 'da-desktop-shell ' : ''}chat-drag-root relative flex h-screen overflow-hidden rounded-[var(--da-window-radius,24px)] border border-[var(--as-border)] bg-[linear-gradient(160deg,var(--bg-window-start),var(--bg-window-end))] text-[var(--as-fg)]`}
      style={isDesktop ? ({ '--da-window-radius': '24px' } as CSSProperties) : undefined}
      onDragOver={isDesktop ? onDragOver : undefined}
      onDragLeave={isDesktop ? onDragLeave : undefined}
      onDrop={isDesktop ? onDrop : undefined}
      onPointerDown={isDesktop ? undefined : onPointerDown}
    >
      {sidebarVisible && (
        isDesktop ? (
          <aside
            aria-label={TEXT.DESKTOP_CONVERSATIONS_LABEL}
            data-no-drag
            data-collapsed={sidebarCollapsed ? 'true' : 'false'}
            className="da-desktop-sidebar flex shrink-0 flex-col"
          >
            {sidebar}
          </aside>
        ) : (
          <aside data-no-drag className="flex w-64 shrink-0 flex-col border-r border-[var(--as-border)]">
            {sidebar}
          </aside>
        )
      )}
      <main
        role={isDesktop ? undefined : 'main'}
        aria-label={TEXT.LAUNCHER_ROLE_LABEL}
        className="da-desktop-main flex min-w-0 flex-1 flex-col"
        onPointerDown={isDesktop ? onPointerDown : undefined}
        onDoubleClick={isDesktop ? onDoubleClick : undefined}
      >
        <ChatPanel
          variant={isDesktop ? 'page' : 'bubble'}
          title={topbar}
          transcript={transcript}
          composer={composer}
        />
      </main>
      {isDesktop && inspectorVisible && (
        <>
          <div className="da-desktop-inspector-scrim" aria-hidden data-no-drag onPointerDown={onCloseInspector} />
          <aside
            aria-label={TEXT.DESKTOP_INSPECTOR_LABEL}
            data-no-drag
            className="da-desktop-inspector shrink-0"
          >
            {inspector}
          </aside>
        </>
      )}
      {isDesktop && dragOver && (
        <div className="da-desktop-drop pointer-events-none fixed inset-0 z-40 flex items-center justify-center" role="status">
          <div className="rounded-xl border-2 border-dashed border-[var(--as-primary)] bg-[var(--as-surface-raised)] px-6 py-4 text-sm">
            {TEXT.DESKTOP_DROP_FILES}
          </div>
        </div>
      )}
      <SelectionContextMenu
        translationTarget={selectionTranslationTarget}
        onInsertText={onInsertSelectionText}
      />
      {overlays}
    </div>
  );
}
