import type {
  CSSProperties,
  DragEvent,
  JSX,
  MouseEvent,
  PointerEventHandler,
  ReactNode,
} from 'react';

export interface DesktopWindowFrameProps {
  desktop?: boolean;
  sidebar?: ReactNode;
  end?: ReactNode;
  overlays?: ReactNode;
  children: ReactNode;
  className?: string;
  onDragOver?: (event: DragEvent<HTMLDivElement>) => void;
  onDragLeave?: (event: DragEvent<HTMLDivElement>) => void;
  onDrop?: (event: DragEvent<HTMLDivElement>) => void;
  onPointerDown?: PointerEventHandler<HTMLElement>;
  onDoubleClick?: (event: MouseEvent<HTMLElement>) => void;
  mainRole?: 'main';
  mainAriaLabel?: string;
  mainPointerDown?: PointerEventHandler<HTMLElement>;
  mainDoubleClick?: (event: MouseEvent<HTMLElement>) => void;
}

export function DesktopWindowFrame({
  desktop = true,
  sidebar,
  end,
  overlays,
  children,
  className = '',
  onDragOver,
  onDragLeave,
  onDrop,
  onPointerDown,
  onDoubleClick,
  mainRole,
  mainAriaLabel,
  mainPointerDown,
  mainDoubleClick,
}: DesktopWindowFrameProps): JSX.Element {
  return (
    <div
      className={`${desktop ? 'da-desktop-shell ' : ''}chat-drag-root relative flex h-screen overflow-hidden rounded-[var(--da-window-radius,24px)] border border-[var(--as-border)] bg-[linear-gradient(160deg,var(--bg-window-start),var(--bg-window-end))] text-[var(--as-fg)] ${className}`.trim()}
      style={desktop ? ({ '--da-window-radius': '24px' } as CSSProperties) : undefined}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      onPointerDown={onPointerDown}
      onDoubleClick={onDoubleClick}
    >
      {sidebar}
      <main
        role={mainRole}
        aria-label={mainAriaLabel}
        className="da-desktop-main flex min-w-0 flex-1 flex-col"
        onPointerDown={mainPointerDown}
        onDoubleClick={mainDoubleClick}
      >
        {children}
      </main>
      {end}
      {overlays}
    </div>
  );
}
