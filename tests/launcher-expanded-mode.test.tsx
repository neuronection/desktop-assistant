// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeAll, vi } from 'vitest';
import { StrictMode } from 'react';
import { act, cleanup, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { ChatApp } from '@renderer/chat-react/ChatApp';
import { AppConfig, DEFAULT_CONFIG } from '@shared/config/AppConfig';
import { TEXT } from '@shared/constants/text';
import type { CommandCatalogSnapshot } from '@shared/commands';
import type { TurnEvent } from '@shared/types';

beforeAll(() => {
  if (!('ResizeObserver' in window)) {
    Object.defineProperty(window, 'ResizeObserver', {
      writable: true,
      value: class {
        observe(): void {}
        unobserve(): void {}
        disconnect(): void {}
      },
    });
  }
  if (!Element.prototype.scrollIntoView) {
    Element.prototype.scrollIntoView = () => {};
  }
});

afterEach(cleanup);

const CATALOG: CommandCatalogSnapshot = {
  entries: [
    {
      id: 'nav:new-conversation',
      kind: 'builtin',
      title: 'New conversation',
      category: 'navigation',
      aliases: ['new'],
      source: 'system',
      scopes: { palette: true, agent: false },
      args: [],
      action: 'nav:new-conversation',
    },
  ],
  recent: [],
  pins: [],
};

function mockApi(uiState: Record<string, unknown> = {}) {
  window.electronAPI = {
    loadConfig: vi.fn(async () => ({ ...DEFAULT_CONFIG }) as AppConfig),
    onConfigUpdate: vi.fn(() => () => {}),
    getConversationById: vi.fn(async () => null),
    getUiState: vi.fn(async () => uiState),
    saveUiState: vi.fn(async () => {}),
    getAllConversations: vi.fn(async () => []),
    onTurnEvent: vi.fn(() => () => {}),
    startTurn: vi.fn(async () => 'turn_1'),
    cancelTurn: vi.fn(async () => {}),
    resizeWindow: vi.fn(),
    resizeCornerStart: vi.fn(async () => {}),
    resizeCornerUpdate: vi.fn(async () => {}),
    resizeCornerEnd: vi.fn(async () => {}),
    hideWindow: vi.fn(),
    minimizeWindow: vi.fn(async () => {}),
    openDesktop: vi.fn(async () => {}),
    openLauncher: vi.fn(async () => {}),
    onSettingsOpen: vi.fn(async () => {}),
    onSessionSync: vi.fn(() => () => {}),
    onLauncherToggleExpand: vi.fn(() => () => {}),
    onLauncherOpenConversation: vi.fn(() => () => {}),
    onLauncherNewConversation: vi.fn(() => () => {}),
    onLauncherSetMode: vi.fn(() => () => {}),
    getCommandCatalog: vi.fn(async () => CATALOG),
    executeCommand: vi.fn(async () => ({ status: 'done' as const })),
  } as unknown as typeof window.electronAPI;
}

async function renderExpanded(uiState: Record<string, unknown> = {}): Promise<HTMLElement> {
  mockApi(uiState);
  const { container } = render(<StrictMode><ChatApp onThemeChange={vi.fn()} /></StrictMode>);
  const textarea = await screen.findByRole('textbox');
  fireEvent.change(textarea, { target: { value: 'hello' } });
  fireEvent.keyDown(textarea, { key: 'Enter' });
  await waitFor(() => expect(window.electronAPI.startTurn as ReturnType<typeof vi.fn>).toHaveBeenCalled());
  const emit = (event: TurnEvent) => {
    const handler = (window.electronAPI.onTurnEvent as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] as ((event: TurnEvent) => void) | undefined;
    handler?.(event);
  };
  emit({ tempMessageId: 'turn_1', conversationId: 'temp-1', seq: 1, phase: 'queued' } as TurnEvent);
  emit({ tempMessageId: 'turn_1', conversationId: 'temp-1', seq: 2, phase: 'streaming', delta: 'Hi!' } as TurnEvent);
  emit({ tempMessageId: 'turn_1', conversationId: 'temp-1', seq: 3, phase: 'finished' } as TurnEvent);
  await waitFor(() => expect(screen.queryByText('Hi!')).toBeNull());
  fireEvent.keyDown(document, { key: 'e', ctrlKey: true });
  await screen.findByRole('button', { name: 'New conversation' });
  return container;
}

describe('launcher expanded mode', () => {
  it('keeps expand mode when starting a new conversation and clears the transcript', async () => {
    const container = await renderExpanded();

    fireEvent.click(screen.getByRole('button', { name: 'New conversation' }));

    expect(screen.getByRole('button', { name: 'New conversation' })).toBeTruthy();
    expect(await screen.findByText('Ask AI anything…')).toBeTruthy();
    expect(container.querySelector('aside')).toBeNull();
  });

  it('has no composer dropdown in expand mode — one segmented view switcher in the header', async () => {
    const container = await renderExpanded();

    expect(screen.queryByRole('button', { name: 'More' })).toBeNull();
    expect(screen.getByRole('group', { name: TEXT.SWITCH_VIEW_ARIA })).toBeTruthy();
    expect(
      screen.getByRole('button', { name: new RegExp(TEXT.VIEW_EXPANDED) }).getAttribute('aria-pressed')
    ).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: new RegExp(TEXT.VIEW_COMPACT) }));
    await waitFor(() => expect(container.querySelector('[data-as="chat-panel-header"]')).toBeNull());
    expect(container.querySelector('aside')).toBeNull();
  });

  it('puts model and persona controls in the composer footer instead of the header', async () => {
    const container = await renderExpanded();
    const header = container.querySelector('[data-as="chat-panel-header"]') as HTMLElement;
    expect(header.querySelector('[data-as="persona-header-identity"]')).toBeNull();
    const group = screen.getByRole('group', { name: TEXT.DESKTOP_CONTEXT_BAR_LABEL });
    const composer = container.querySelector('[data-as="chat-composer"]') as HTMLElement;
    expect(composer.contains(group)).toBe(true);
    expect(within(group).getByRole('button', { name: TEXT.INSPECTOR_SPEAK })).toBeTruthy();
  });

  it('keeps Clear out of the panel header and the history rail footer', async () => {
    const container = await renderExpanded();
    expect(screen.queryByRole('button', { name: TEXT.LAUNCHER_CLEAR_CONVERSATION })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: TEXT.LAUNCHER_HISTORY_SHOW }));
    await waitFor(() => expect(container.querySelector('.da-sidebar-footer')).toBeTruthy());
    expect(container.querySelector('[data-testid="clear-conversation"]')).toBeNull();
    expect(container.querySelector('[data-testid="duplicate-conversation"]')).toBeNull();
  });

  it('opens the history rail closed by default even when a previous session stored it open', async () => {
    const container = await renderExpanded({ launcherHistoryVisible: true });
    expect(container.querySelector('aside')).toBeNull();
    expect(screen.getByRole('button', { name: TEXT.LAUNCHER_HISTORY_SHOW }).getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(screen.getByRole('button', { name: TEXT.LAUNCHER_HISTORY_SHOW }));
    await waitFor(() => expect(container.querySelector('aside')).toBeTruthy());
    expect(window.electronAPI.saveUiState).not.toHaveBeenCalled();

    fireEvent.keyDown(document, { key: 'e', ctrlKey: true });
    await waitFor(() => expect(container.querySelector('[data-as="chat-panel-header"]')).toBeNull());
    fireEvent.keyDown(document, { key: 'e', ctrlKey: true });
    await screen.findByRole('button', { name: 'New conversation' });
    expect(container.querySelector('aside')).toBeNull();
    expect(screen.getByRole('button', { name: TEXT.LAUNCHER_HISTORY_SHOW }).getAttribute('aria-pressed')).toBe('false');
  });

  it('shows the fixed in-window chords on the view switcher segments', async () => {
    await renderExpanded();
    expect(screen.getByRole('button', { name: new RegExp(TEXT.VIEW_EXPANDED) }).getAttribute('title')).toContain('Ctrl+E');
    expect(screen.getByRole('button', { name: new RegExp(TEXT.VIEW_DESKTOP) }).getAttribute('title')).toContain('Ctrl+D');
  });

  it('keeps hide-to-tray as the only window control in the top menu — no minimize', async () => {
    mockApi();
    render(<StrictMode><ChatApp onThemeChange={vi.fn()} /></StrictMode>);
    await screen.findByRole('textbox');
    fireEvent.keyDown(document, { key: 'e', ctrlKey: true });
    await screen.findByRole('button', { name: 'New conversation' });

    expect(screen.queryByRole('button', { name: TEXT.DESKTOP_MINIMIZE })).toBeNull();
    const hide = screen.getByRole('button', { name: TEXT.DESKTOP_HIDE_TO_TRAY });
    expect(screen.queryByRole('menuitem', { name: new RegExp(TEXT.DESKTOP_HIDE_TO_TRAY, 'i') })).toBeNull();

    fireEvent.click(hide);
    await waitFor(() =>
      expect(window.electronAPI.hideWindow as ReturnType<typeof vi.fn>).toHaveBeenCalledTimes(1)
    );
  });

  it('toggles the conversation sidebar closed as well as open', async () => {
    const container = await renderExpanded();

    const toggle = () => screen.getByRole('button', { name: 'Show conversations' });
    fireEvent.click(toggle());
    await waitFor(() => expect(container.querySelector('aside')).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: 'Hide conversations' }));
    await waitFor(() => expect(container.querySelector('aside')).toBeNull());
  });

  it('closes the conversation sidebar from its own header button', async () => {
    const container = await renderExpanded();

    fireEvent.click(screen.getByRole('button', { name: 'Show conversations' }));
    await waitFor(() => expect(container.querySelector('aside')).toBeTruthy());
    expect(screen.getByRole('button', { name: 'Close conversations' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Close conversations' }));
    await waitFor(() => expect(container.querySelector('aside')).toBeNull());
    expect(screen.getByRole('button', { name: 'Show conversations' })).toBeTruthy();
  });

  it('expands and collapses via the launcher:set-mode push (desktop handoff)', async () => {
    mockApi();
    render(<StrictMode><ChatApp onThemeChange={vi.fn()} /></StrictMode>);
    await screen.findByRole('textbox');
    const subscribe = window.electronAPI.onLauncherSetMode as unknown as ReturnType<typeof vi.fn>;
    const handler = subscribe.mock.calls[0]?.[0] as ((mode: 'compact' | 'expanded') => void) | undefined;
    expect(handler).toBeTruthy();
    handler?.('expanded');
    await screen.findByText('Conversation');
    handler?.('compact');
    await waitFor(() => expect(screen.queryByText('Conversation')).toBeNull());
  });

  it('starts a new conversation from the /new palette row', async () => {
    const container = await renderExpanded();

    const input = await screen.findByRole('textbox');
    fireEvent.change(input, { target: { value: '/new' } });
    await screen.findByRole('listbox', { name: /commands/i });
    fireEvent.keyDown(document, { key: 'Enter' });

    await waitFor(() => expect(screen.queryByText('Hi!')).toBeNull());
    expect(await screen.findByText('Ask AI anything…')).toBeTruthy();
    expect((window.electronAPI.executeCommand as ReturnType<typeof vi.fn>)).not.toHaveBeenCalledWith(
      'nav:new-conversation',
      expect.anything(),
      expect.anything()
    );
    expect((window.electronAPI.startTurn as ReturnType<typeof vi.fn>)).toHaveBeenCalledTimes(1);
    expect(container.querySelector('aside')).toBeNull();
  });
});

describe('launcher opened from the HUD', () => {
  it('switches to expanded mode when main asks for the chat', async () => {
    mockApi();
    const { container } = render(<ChatApp onThemeChange={vi.fn()} />);
    await screen.findByRole('textbox');
    expect(container.querySelector('[data-as="chat-panel-header"]')).toBeNull();

    const handler = (window.electronAPI.onLauncherOpenConversation as ReturnType<typeof vi.fn>).mock
      .calls[0]?.[0] as ((payload: { id?: string; expanded?: boolean }) => void) | undefined;
    expect(handler).toBeTruthy();
    act(() => handler?.({ expanded: true }));

    await waitFor(() => expect(container.querySelector('[data-as="chat-panel-header"]')).toBeTruthy());
  });
});
