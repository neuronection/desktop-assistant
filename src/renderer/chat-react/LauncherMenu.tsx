import { useEffect, useLayoutEffect, useRef, type ComponentType, type JSX, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useLatestRef } from './useLatestRef';
import { Download, History, Info, Keyboard, Settings, SquarePen, Volume2, X } from 'lucide-react';
import { TEXT, interpolate } from '@shared/constants/text';

export interface LauncherMenuConversation {
  id: string;
  title: string;
  updatedAt?: string;
}

export interface LauncherMenuProps {
  onNewConversation: () => void;
  onOpenSettings: () => void;
  onOpenAbout: () => void;
  onHide: () => void;
  onOpenHistory: () => void;
  onOpenSpeechHistory: () => void;
  onOpenShortcuts: () => void;
  conversations: LauncherMenuConversation[];
  activeId: string | null;
  onClose: () => void;
  updateVersion?: string | null;
  onOpenUpdate: () => void;
}

interface MenuTileItem {
  key: string;
  icon: ComponentType<{ className?: string }>;
  label: string;
  shortcut?: string;
  badge?: number;
  action: () => void;
}

const tileClass =
  'group flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors duration-100 hover:bg-[var(--as-secondary)] focus-visible:outline-2 focus-visible:outline-[var(--as-focus-ring)]';
const iconTileClass =
  'flex size-6 shrink-0 items-center justify-center rounded-md border border-transparent bg-[var(--as-secondary)]/70 text-[var(--as-fg)]/70 transition-colors duration-100 group-hover:border-[var(--as-primary)]/30 group-hover:bg-[var(--as-primary)]/10 group-hover:text-[var(--as-primary)]';
const shortcutClass =
  'shrink-0 rounded border border-[var(--as-border)] bg-[var(--as-secondary)]/60 px-1 py-0.5 text-[10px] font-medium leading-none opacity-60';
const focusRingClass = 'focus-visible:outline-2 focus-visible:outline-[var(--as-focus-ring)]';

function MenuTile({ item }: { item: MenuTileItem }): JSX.Element {
  return (
    <button type="button" role="menuitem" className={tileClass} onClick={item.action}>
      <span className={iconTileClass} aria-hidden>
        <item.icon className="size-3.5" />
      </span>
      <span className="min-w-0 flex-1 truncate">{item.label}</span>
      {typeof item.badge === 'number' && item.badge > 0 && (
        <span className="shrink-0 rounded-full bg-[var(--as-primary)]/15 px-1.5 py-0.5 text-[10px] font-medium text-[var(--as-primary)]">
          {item.badge}
        </span>
      )}
      {item.shortcut && <kbd className={shortcutClass}>{item.shortcut}</kbd>}
    </button>
  );
}

function MenuSeparator(): JSX.Element {
  return <div role="separator" className="my-1 border-t border-[var(--as-border)]" />;
}

export function LauncherMenu(props: LauncherMenuProps): JSX.Element {
  const ref = useRef<HTMLDivElement | null>(null);
  const { onClose } = props;
  const onCloseRef = useLatestRef(onClose);

  useLayoutEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onCloseRef.current();
      }
    };
    const onPointerDown = (event: PointerEvent): void => {
      if (ref.current && !ref.current.contains(event.target as Node)) {
        onCloseRef.current();
      }
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, []);

  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>('button[role="menuitem"]')?.focus();
  }, []);

  const moveFocus = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Home' && event.key !== 'End') {
      return;
    }
    const items = Array.from(
      ref.current?.querySelectorAll<HTMLButtonElement>('button[role="menuitem"], button[role="menuitemradio"]') ?? []
    );
    if (items.length === 0) {
      return;
    }
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    let next: number;
    if (event.key === 'ArrowDown') {
      next = current < 0 ? 0 : (current + 1) % items.length;
    } else if (event.key === 'ArrowUp') {
      next = current < 0 ? items.length - 1 : (current - 1 + items.length) % items.length;
    } else if (event.key === 'Home') {
      next = 0;
    } else {
      next = items.length - 1;
    }
    event.preventDefault();
    items[next].focus();
  };

  const menuItems: MenuTileItem[] = [
    { key: 'new', icon: SquarePen, label: TEXT.MENU_NEW_CONVERSATION, action: () => { onClose(); props.onNewConversation(); } },
    { key: 'history', icon: History, label: TEXT.MENU_HISTORY, badge: props.conversations.length, action: () => { onClose(); props.onOpenHistory(); } },
    { key: 'speech', icon: Volume2, label: TEXT.SPEECH_HISTORY_MENU, action: () => { onClose(); props.onOpenSpeechHistory(); } },
    { key: 'settings', icon: Settings, label: TEXT.MENU_SETTINGS, action: () => { onClose(); props.onOpenSettings(); } },
    { key: 'shortcuts', icon: Keyboard, label: TEXT.SHORTCUTS_MENU, shortcut: TEXT.SHORTCUT_SHORTCUTS, action: () => { onClose(); props.onOpenShortcuts(); } },
    { key: 'hide', icon: X, label: TEXT.DESKTOP_HIDE_TO_TRAY, action: () => { onClose(); props.onHide(); } },
  ];

  const aboutItem: MenuTileItem = { key: 'about', icon: Info, label: TEXT.MENU_ABOUT, action: () => { onClose(); props.onOpenAbout(); } };

  const updateItem: MenuTileItem | null = props.updateVersion
    ? {
        key: 'update',
        icon: Download,
        label: `${TEXT.UPDATE_LAUNCHER_TILE} — ${props.updateVersion}`,
        action: () => {
          onClose();
          props.onOpenUpdate();
        },
      }
    : null;

  return (
    <div
      ref={ref}
      data-no-drag
      role="menu"
      aria-label={TEXT.MENU_LAUNCHER_LABEL}
      onKeyDown={moveFocus}
      className="da-rise mb-1 ml-auto w-64 overflow-hidden rounded-xl border border-[var(--as-border)] bg-[var(--as-surface-raised)] p-1.5 text-sm shadow-xl"
    >
      {updateItem && (
        <>
          <MenuTile item={updateItem} />
          <MenuSeparator />
        </>
      )}
      {menuItems.slice(0, 3).map((item) => (
        <MenuTile key={item.key} item={item} />
      ))}
      <MenuSeparator />
      {menuItems.slice(3).map((item) => (
        <MenuTile key={item.key} item={item} />
      ))}
      <MenuSeparator />
      <MenuTile item={aboutItem} />
    </div>
  );
}
