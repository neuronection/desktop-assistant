import type { CSSProperties, DragEvent, JSX, MouseEvent, PointerEventHandler, ReactNode } from 'react';
import { TEXT } from '@shared/constants/text';

export interface DesktopShellProps {
  sidebarVisible: boolean;
  sidebarCollapsed: boolean;
  inspectorVisible: boolean;
  sidebar: ReactNode;
  main: ReactNode;
  inspector: ReactNode;
  onCloseInspector: () => void;
  dragOver: boolean;
  onDragOver: (event: DragEvent<HTMLDivElement>) => void;
  onDragLeave: (event: DragEvent<HTMLDivElement>) => void;
  onDrop: (event: DragEvent<HTMLDivElement>) => void;
  onPointerDown: PointerEventHandler<HTMLElement>;
  onDoubleClick: (event: MouseEvent<HTMLElement>) => void;
  children?: ReactNode;
}

export function DesktopShell({
  sidebarVisible,
  sidebarCollapsed,
  inspectorVisible,
  sidebar,
  main,
  inspector,
  onCloseInspector,
  dragOver,
  onDragOver,
  onDragLeave,
  onDrop,
  onPointerDown,
  onDoubleClick,
  children,
}: DesktopShellProps): JSX.Element {
  return (
    <div
      className="da-desktop-shell chat-drag-root relative flex h-screen overflow-hidden rounded-[var(--da-window-radius,24px)] border border-[var(--as-border)] bg-[linear-gradient(160deg,var(--bg-window-start),var(--bg-window-end))] text-[var(--as-fg)]"
      style={{ '--da-window-radius': '24px' } as CSSProperties}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      {sidebarVisible && (
        <aside
          aria-label={TEXT.DESKTOP_CONVERSATIONS_LABEL}
          data-no-drag
          data-collapsed={sidebarCollapsed ? 'true' : 'false'}
          className="da-desktop-sidebar flex shrink-0 flex-col"
        >
          {sidebar}
        </aside>
      )}
      <main
        aria-label={TEXT.LAUNCHER_ROLE_LABEL}
        className="da-desktop-main flex min-w-0 flex-1 flex-col"
        onPointerDown={onPointerDown}
        onDoubleClick={onDoubleClick}
      >
        {main}
      </main>
      {inspectorVisible && (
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
      {dragOver && (
        <div className="da-desktop-drop pointer-events-none fixed inset-0 z-40 flex items-center justify-center" role="status">
          <div className="rounded-xl border-2 border-dashed border-[var(--as-primary)] bg-[var(--as-surface-raised)] px-6 py-4 text-sm">
            {TEXT.DESKTOP_DROP_FILES}
          </div>
        </div>
      )}
      {children}
    </div>
  );
}
