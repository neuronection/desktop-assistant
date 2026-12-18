// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeAll, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ChatApp } from '@renderer/chat-react/ChatApp';
import { AppConfig, DEFAULT_CONFIG } from '@shared/config/AppConfig';
import { shouldExpandForHistory } from '@renderer/chat-react/launcherState';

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

function conversationWith(messages: Array<{ id: string; role: 'user' | 'assistant'; content: string }>) {
  return {
    id: 'conv-1',
    title: 'Research notes',
    createdAt: new Date(),
    updatedAt: new Date(),
    isArchived: false,
    messages: messages.map((message) => ({
      ...message,
      conversationId: 'conv-1',
      createdAt: new Date(),
    })),
  };
}

function mockApi(conversation: ReturnType<typeof conversationWith>) {
  const focusListeners: Array<() => void> = [];
  const api = {
    loadConfig: vi.fn(async () => ({ ...DEFAULT_CONFIG }) as AppConfig),
    onConfigUpdate: vi.fn(() => () => {}),
    getConversationById: vi.fn(async (id: string) => (id === 'conv-1' ? conversation : null)),
    getAllConversations: vi.fn(async () => [conversation]),
    onTurnEvent: vi.fn(() => () => {}),
    startTurn: vi.fn(async () => 'turn_1'),
    cancelTurn: vi.fn(async () => {}),
    resizeWindow: vi.fn(),
    hideWindow: vi.fn(async () => {}),
    openDesktop: vi.fn(async () => {}),
    onSettingsOpen: vi.fn(async () => {}),
    onLauncherToggleExpand: vi.fn(() => () => {}),
    onSessionSync: vi.fn(() => () => {}),
    onFocusInput: vi.fn((callback: () => void) => {
      focusListeners.push(callback);
      return () => {
        const index = focusListeners.indexOf(callback);
        if (index >= 0) {
          focusListeners.splice(index, 1);
        }
      };
    }),
    clipboardChanged: vi.fn(async () => ({ changed: false })),
    getToolCatalog: vi.fn(async () => []),
  };
  window.electronAPI = api as unknown as typeof window.electronAPI;
  return { api, summon: () => focusListeners.forEach((listener) => listener()) };
}

describe('launcher auto-expand for longer conversations', () => {
  it('decides by user/assistant message count', () => {
    expect(shouldExpandForHistory([])).toBe(false);
    expect(shouldExpandForHistory([{ role: 'user' }, { role: 'assistant' }])).toBe(false);
    expect(shouldExpandForHistory([{ role: 'user' }, { role: 'assistant' }, { role: 'user' }])).toBe(true);
    expect(shouldExpandForHistory([{ role: 'user' }, { role: 'assistant' }, { role: 'assistant' }])).toBe(true);
  });

  it('opens expanded mode on summon when the active conversation has more than one exchange', async () => {
    const conversation = conversationWith([
      { id: 'u1', role: 'user', content: 'First question' },
      { id: 'a1', role: 'assistant', content: 'Older answer' },
      { id: 'u2', role: 'user', content: 'Latest question' },
      { id: 'a2', role: 'assistant', content: 'Latest answer' },
    ]);
    const { summon } = mockApi(conversation);
    render(<ChatApp onThemeChange={vi.fn()} />);
    await screen.findByRole('textbox');
    const sync = window.electronAPI.onSessionSync as unknown as ReturnType<typeof vi.fn>;
    const syncHandler = sync.mock.calls[0]?.[0] as ((id: string) => void) | undefined;
    syncHandler?.('conv-1');
    await waitFor(() => expect(screen.getByText(/4 messages/)).toBeTruthy());
    expect(screen.queryByText('Older answer')).toBeNull();

    summon();
    expect(await screen.findByText('Older answer')).toBeTruthy();
    expect(screen.getByText('Latest answer')).toBeTruthy();
  });

  it('stays compact on summon for a single exchange', async () => {
    const conversation = conversationWith([
      { id: 'u1', role: 'user', content: 'Only question' },
      { id: 'a1', role: 'assistant', content: 'Only answer' },
    ]);
    const { summon } = mockApi(conversation);
    render(<ChatApp onThemeChange={vi.fn()} />);
    await screen.findByRole('textbox');
    const sync = window.electronAPI.onSessionSync as unknown as ReturnType<typeof vi.fn>;
    const syncHandler = sync.mock.calls[0]?.[0] as ((id: string) => void) | undefined;
    syncHandler?.('conv-1');
    await waitFor(() => expect(screen.getByText(/2 messages/)).toBeTruthy());

    summon();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(screen.queryByText('Only answer')).toBeNull();
  });
});

describe('launcher auto-expand on follow-up send', () => {
  it('opens expanded mode when a second user message is sent from compact mode', async () => {
    const conversation = conversationWith([
      { id: 'u1', role: 'user', content: 'First question' },
      { id: 'a1', role: 'assistant', content: 'First answer' },
    ]);
    const { api } = mockApi(conversation);
    const { container } = render(<ChatApp onThemeChange={vi.fn()} />);
    await screen.findByRole('textbox');
    const sync = window.electronAPI.onSessionSync as unknown as ReturnType<typeof vi.fn>;
    const syncHandler = sync.mock.calls[0]?.[0] as ((id: string) => void) | undefined;
    syncHandler?.('conv-1');
    await waitFor(() => expect(screen.getByText(/2 messages/)).toBeTruthy());
    expect(container.querySelector('[data-as="chat-panel-header"]')).toBeNull();

    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: 'Second question' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(api.startTurn).toHaveBeenCalled());
    await waitFor(() => expect(container.querySelector('[data-as="chat-panel-header"]')).toBeTruthy());
  });
});
