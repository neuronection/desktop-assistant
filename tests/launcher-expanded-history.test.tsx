// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeAll, vi } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { ChatApp } from '@renderer/chat-react/ChatApp';
import { AppConfig, DEFAULT_CONFIG } from '@shared/config/AppConfig';
import { TEXT } from '@shared/constants/text';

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

const today = new Date().toISOString();
const earlier = new Date(Date.now() - 3 * 86_400_000).toISOString();

const activeConversation = {
  id: 'conv-1',
  title: 'Greeting and planning',
  createdAt: new Date(),
  updatedAt: new Date(),
  isArchived: false,
  messages: [
    {
      id: 'msg-1',
      content: 'Earlier answer',
      role: 'assistant',
      conversationId: 'conv-1',
      createdAt: new Date(),
    },
  ],
};

const olderConversation = {
  id: 'conv-2',
  title: 'Older conversation',
  createdAt: new Date(),
  updatedAt: new Date(),
  isArchived: false,
  messages: [],
};

function mockApi() {
  window.electronAPI = {
    loadConfig: vi.fn(async () => ({ ...DEFAULT_CONFIG }) as AppConfig),
    onConfigUpdate: vi.fn(() => () => {}),
    getConversationById: vi.fn(async (id: string) =>
      id === 'conv-1' ? activeConversation : id === 'conv-2' ? olderConversation : null
    ),
    getAllConversations: vi.fn(async () => [
      { id: 'conv-1', title: activeConversation.title, updatedAt: today },
      { id: 'conv-2', title: olderConversation.title, updatedAt: earlier },
    ]),
    updateConversation: vi.fn(async () => {}),
    onTurnEvent: vi.fn(() => () => {}),
    startTurn: vi.fn(async () => 'turn_1'),
    cancelTurn: vi.fn(async () => {}),
    resizeWindow: vi.fn(),
    hideWindow: vi.fn(),
    openDesktop: vi.fn(async () => {}),
    onSettingsOpen: vi.fn(async () => {}),
    onLauncherToggleExpand: vi.fn(() => () => {}),
    onSessionSync: vi.fn(() => () => {}),
    onLauncherSetMode: vi.fn(() => () => {}),
  } as unknown as typeof window.electronAPI;
}

async function openExpandedHistory(): Promise<HTMLElement> {
  mockApi();
  const { container } = render(<ChatApp onThemeChange={vi.fn()} />);
  await screen.findByRole('textbox');
  const sync = window.electronAPI.onSessionSync as unknown as ReturnType<typeof vi.fn>;
  const syncHandler = sync.mock.calls[0]?.[0] as ((id: string) => void) | undefined;
  syncHandler?.('conv-1');
  fireEvent.keyDown(document, { key: 'e', ctrlKey: true });
  await screen.findByText('Conversation');
  fireEvent.click(screen.getByRole('button', { name: TEXT.LAUNCHER_HISTORY_SHOW }));
  await screen.findByRole('searchbox', { name: TEXT.DESKTOP_SESSION_SEARCH });
  return container;
}

describe('expanded launcher history rail', () => {
  it('uses the same date-grouped session rows and actions as the desktop sidebar', async () => {
    const container = await openExpandedHistory();

    await screen.findByText(TEXT.DESKTOP_SESSION_TODAY);
    expect(screen.getByText(TEXT.DESKTOP_SESSION_EARLIER)).toBeTruthy();
    expect(container.querySelectorAll('.da-session-row')).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: TEXT.DESKTOP_SESSION_ACTIONS })).toHaveLength(2);
    expect(screen.getByText('Greeting and planning')).toBeTruthy();
    expect(container.querySelector('.da-session-time')).toBeTruthy();
    expect(screen.getByText(new RegExp(`^${TEXT.DESKTOP_LOCAL_BADGE}`))).toBeTruthy();
    expect(container.querySelector('[data-testid="duplicate-conversation"]')).toBeNull();
    expect(container.querySelector('[data-testid="clear-conversation"]')).toBeNull();
    expect(screen.queryByRole('button', { name: TEXT.DESKTOP_NEW_CHAT })).toBeNull();

    fireEvent.pointerDown(screen.getAllByRole('button', { name: TEXT.DESKTOP_SESSION_ACTIONS })[0], {
      button: 0,
      ctrlKey: false,
    });
    expect(await screen.findByRole('menuitem', { name: TEXT.DESKTOP_SESSION_RENAME })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: TEXT.CONVERSATION_DUPLICATE })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: TEXT.DESKTOP_SESSION_EXPORT })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: TEXT.LAUNCHER_CLEAR_CONVERSATION })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: TEXT.DELETE_BUTTON })).toBeTruthy();
  });

  it('groups the topbar actions in a predictable order with one New conversation action', async () => {
    const container = await openExpandedHistory();
    const header = container.querySelector('[data-as="chat-panel-header"]') as HTMLElement;
    const newChat = within(header).getByRole('button', { name: TEXT.MENU_NEW_CONVERSATION });
    const settings = within(header).getByRole('button', { name: TEXT.LAUNCHER_SETTINGS_TITLE });
    const switcher = within(header).getByRole('group', { name: TEXT.SWITCH_VIEW_ARIA });
    const hide = within(header).getByRole('button', { name: TEXT.DESKTOP_HIDE_TO_TRAY });
    const follows = (first: Node, second: Node): boolean =>
      Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(newChat, settings)).toBe(true);
    expect(follows(settings, switcher)).toBe(true);
    expect(follows(switcher, hide)).toBe(true);
  });

  it('filters conversations by title with the shared search field', async () => {
    const container = await openExpandedHistory();
    const search = screen.getByRole('searchbox', { name: TEXT.DESKTOP_SESSION_SEARCH });

    fireEvent.change(search, { target: { value: 'Older' } });
    await waitFor(() => expect(screen.queryByText('Greeting and planning')).toBeNull());
    expect(screen.getByText('Older conversation')).toBeTruthy();
    expect(container.querySelectorAll('.da-session-row')).toHaveLength(0);
    expect(screen.queryByText(TEXT.DESKTOP_SEARCH_MESSAGES_GROUP)).toBeNull();
  });
});
