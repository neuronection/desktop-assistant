import { useRef, type ComponentType, type JSX, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { TEXT } from '@shared/constants/text';
import { inWindowShortcutFor } from '@shared/shortcuts';
import { DesktopModeIcon, ExpandedModeIcon, LauncherModeIcon } from './modeIcons';

export type ViewId = 'compact' | 'expanded' | 'desktop';

interface ViewOption {
  id: ViewId;
  label: string;
  icon: ComponentType<{ className?: string }>;
}

function views(): ViewOption[] {
  return [
    { id: 'compact', label: TEXT.VIEW_COMPACT, icon: LauncherModeIcon },
    { id: 'expanded', label: TEXT.VIEW_EXPANDED, icon: ExpandedModeIcon },
    { id: 'desktop', label: TEXT.VIEW_DESKTOP, icon: DesktopModeIcon },
  ];
}

function shortcutHints(): Partial<Record<ViewId, string>> {
  const expand = inWindowShortcutFor(TEXT.HOTKEYS_FIXED_EXPAND);
  const desktop = inWindowShortcutFor(TEXT.HOTKEYS_FIXED_DESKTOP);
  return {
    ...(expand !== null ? { expanded: expand } : {}),
    ...(desktop !== null ? { desktop } : {}),
  };
}

export type ViewSwitcherVariant = 'segmented' | 'toolbar';

export interface ViewSwitcherProps {
  variant?: ViewSwitcherVariant;
  current: ViewId;
  onSelect: (view: ViewId) => void;
  hints?: Partial<Record<ViewId, string>>;
  attention?: Partial<Record<ViewId, boolean>>;
  className?: string;
}

export function ViewSwitcher({
  variant = 'segmented',
  current,
  onSelect,
  hints,
  attention,
  className = '',
}: ViewSwitcherProps): JSX.Element {
  const rootRef = useRef<HTMLDivElement>(null);
  const resolvedHints = hints ?? shortcutHints();
  const viewsList = views();

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (
      event.key !== 'ArrowRight' &&
      event.key !== 'ArrowDown' &&
      event.key !== 'ArrowLeft' &&
      event.key !== 'ArrowUp' &&
      event.key !== 'Home' &&
      event.key !== 'End'
    ) {
      return;
    }
    const items = Array.from(rootRef.current?.querySelectorAll<HTMLButtonElement>('[data-view-option]') ?? []);
    if (items.length === 0) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Home') {
      items[0].focus();
      return;
    }
    if (event.key === 'End') {
      items[items.length - 1].focus();
      return;
    }
    const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement);
    const forward = event.key === 'ArrowRight' || event.key === 'ArrowDown';
    const next = currentIndex < 0 ? 0 : (currentIndex + (forward ? 1 : -1) + items.length) % items.length;
    items[next].focus();
  };

  return (
    <div
      ref={rootRef}
      role="group"
      aria-label={TEXT.SWITCH_VIEW_ARIA}
      data-testid="view-switcher"
      onKeyDown={onKeyDown}
      data-variant={variant}
      className={`da-view-switcher${variant === 'toolbar' ? ' da-view-switcher--toolbar' : ''} ${className}`.trim()}
    >
      {viewsList.map((view) => {
        const active = view.id === current;
        const hint = resolvedHints[view.id];
        const label = hint ? `${view.label} (${hint})` : view.label;
        const Icon = view.icon;
        return (
          <button
            key={view.id}
            type="button"
            data-view-option={view.id}
            data-testid={`view-option-${view.id}`}
            data-expand-hint={attention?.[view.id] || undefined}
            aria-label={label}
            aria-pressed={active}
            title={label}
            onClick={() => onSelect(view.id)}
            className="da-view-switcher-button"
          >
            <Icon className="size-3.5" />
          </button>
        );
      })}
    </div>
  );
}
