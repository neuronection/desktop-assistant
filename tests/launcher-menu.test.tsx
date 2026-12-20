// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import { LauncherMenu, type LauncherMenuConversation } from '@renderer/chat-react/LauncherMenu';
import { TEXT } from '@shared/constants/text';

afterEach(cleanup);

function renderMenu(overrides: Partial<Parameters<typeof LauncherMenu>[0]> = {}) {
  const props = {
    onNewConversation: vi.fn(),
    onOpenSettings: vi.fn(),
    onOpenAbout: vi.fn(),
    onHide: vi.fn(),
    onOpenHistory: vi.fn(),
    onOpenSpeechHistory: vi.fn(),
    onOpenShortcuts: vi.fn(),
    conversations: [] as LauncherMenuConversation[],
    activeId: null as string | null,
    onClose: vi.fn(),
    ...overrides,
  };
  render(<LauncherMenu {...props} />);
  return props;
}

const history = (overrides: Partial<LauncherMenuConversation> = {}): LauncherMenuConversation => ({
  id: 'conv-1',
  title: 'Research notes',
  updatedAt: new Date(Date.now() - 3600_000).toISOString(),
  ...overrides,
});

describe('LauncherMenu', () => {
  it('renders the rarely-used actions', () => {
    renderMenu();
    const menu = screen.getByRole('menu', { name: /launcher menu/i });
    expect(menu).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: /new conversation/i })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: /settings/i })).toBeTruthy();
  });

  it('opens Recent speech and closes the menu first', () => {
    const props = renderMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: TEXT.SPEECH_HISTORY_MENU }));
    expect(props.onClose).toHaveBeenCalled();
    expect(props.onOpenSpeechHistory).toHaveBeenCalledTimes(1);
  });

  it('renders the menu inventory (mode switching lives on the input toolbar)', () => {
    renderMenu();
    const items = Array.from(document.querySelectorAll('[role="menuitem"]')).map(
      (node) => node.textContent ?? ''
    );
    expect(items).toEqual([
      TEXT.MENU_NEW_CONVERSATION,
      TEXT.MENU_HISTORY,
      TEXT.SPEECH_HISTORY_MENU,
      TEXT.MENU_SETTINGS,
      `${TEXT.SHORTCUTS_MENU}${TEXT.SHORTCUT_SHORTCUTS}`,
      TEXT.DESKTOP_HIDE_TO_TRAY,
      TEXT.MENU_ABOUT,
    ]);
    expect(document.querySelectorAll('[role="menuitemradio"]')).toHaveLength(0);
  });

  it('shows a conversation-count badge on the history entry', () => {
    renderMenu({ conversations: [history(), history({ id: 'conv-2', title: 'Second' })] });
    expect(screen.getByText('2')).toBeTruthy();
  });

  it('opens history in the expanded workspace instead of an inline submenu', () => {
    const props = renderMenu({ conversations: [history()] });
    fireEvent.click(screen.getByRole('menuitem', { name: new RegExp(TEXT.MENU_HISTORY, 'i') }));
    expect(props.onClose).toHaveBeenCalled();
    expect(props.onOpenHistory).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu', { name: TEXT.MENU_HISTORY_LABEL })).toBeNull();
    expect(screen.queryByText('Research notes')).toBeNull();
  });

  it('escape closes the launcher menu', () => {
    const props = renderMenu({ conversations: [history()] });
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('arrow keys move focus across menu items', () => {
    renderMenu();
    const items = screen.getAllByRole('menuitem');
    (items[0] as HTMLButtonElement).focus();
    fireEvent.keyDown(screen.getByRole('menu', { name: /launcher menu/i }), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(items[1]);
    fireEvent.keyDown(screen.getByRole('menu', { name: /launcher menu/i }), { key: 'ArrowUp' });
    expect(document.activeElement).toBe(items[0]);
    fireEvent.keyDown(screen.getByRole('menu', { name: /launcher menu/i }), { key: 'End' });
    expect(document.activeElement).toBe(items[items.length - 1]);
  });

  it('renders About as the last item and opens the about page', () => {
    const props = renderMenu();
    const items = screen.getAllByRole('menuitem');
    fireEvent.click(screen.getByRole('menuitem', { name: /about/i }));
    expect(props.onClose).toHaveBeenCalled();
    expect(props.onOpenAbout).toHaveBeenCalledTimes(1);
    expect((items[items.length - 1] as HTMLElement).textContent).toMatch(/about/i);
  });
});
