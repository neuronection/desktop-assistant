// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeAll, vi } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { DesktopApp } from '@renderer/chat-react/DesktopApp';
import { DEFAULT_CONFIG } from '@shared/config/AppConfig';
import { TEXT } from '@shared/constants/text';
import type { CommandCatalogSnapshot, TurnEvent } from '@shared/types';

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
  entries: [],
  recent: [],
  pins: [],
};

function mockApi(overrides: Partial<typeof window.electronAPI> = {}) {
  const api = {
    loadConfig: vi.fn(async () => ({ ...DEFAULT_CONFIG })),
    onConfigUpdate: vi.fn(() => () => {}),
    getConversationById: vi.fn(async () => null),
    getMessagesByConversation: vi.fn(async () => []),
    getUiState: vi.fn(async () => ({})),
    saveUiState: vi.fn(async () => {}),
    getConversationTree: vi.fn(async () => ({ activeRootId: null, nodes: [] })),
    setConversationMetadata: vi.fn(async () => {}),
    getAllConversations: vi.fn(async () => []),
    searchMessagesByContent: vi.fn(async () => []),
    onTurnEvent: vi.fn((_callback: (event: TurnEvent) => void) => () => {}),
    startTurn: vi.fn(async () => 'turn_1'),
    cancelTurn: vi.fn(async () => {}),
    resumeTurn: vi.fn(async () => true),
    resizeWindow: vi.fn(),
    hideWindow: vi.fn(),
    minimizeWindow: vi.fn(async () => {}),
    toggleFullScreenWindow: vi.fn(async () => true),
    toggleMaximizeWindow: vi.fn(async () => {}),
    updateConversation: vi.fn(async () => ({})),
    duplicateConversation: vi.fn(async () => ({ id: 'copy-1', title: 'Copy' })),
    saveFile: vi.fn(async () => ({ success: true })),
    openDesktop: vi.fn(async () => {}),
    openLauncher: vi.fn(async () => {}),
    onLauncherSetMode: vi.fn(() => () => {}),
    onSessionSync: vi.fn(() => () => {}),
    getToolCatalog: vi.fn(async () => []),
    onSettingsOpen: vi.fn(async () => {}),
    getCommandCatalog: vi.fn(async () => CATALOG),
    executeCommand: vi.fn(async () => ({ status: 'done' as const })),
    writeToClipboard: vi.fn(async () => true),
    clearCommandHistory: vi.fn(async () => true),
    getMiniApps: vi.fn(async () => ({ masterEnabled: true, removedBundled: [], packs: [] })),
    getMiniAppSources: vi.fn(async () => ({ sources: [], installs: [] })),
    ...overrides,
  };
  window.electronAPI = api as unknown as typeof window.electronAPI;
  return api;
}

async function renderDesktop() {
  render(<DesktopApp />);
  await screen.findByRole('textbox');
}

describe('desktop shell sidebar and shortcuts', () => {
  it('collapses to the icon rail and persists the collapsed state', async () => {
    const api = mockApi();
    await renderDesktop();
    fireEvent.click(screen.getByRole('button', { name: TEXT.DESKTOP_SIDEBAR_COLLAPSE }));
    await waitFor(() => expect(api.saveUiState).toHaveBeenCalledWith({ desktopSidebarCollapsed: true }));
    const expand = screen.getByRole('button', { name: TEXT.DESKTOP_SIDEBAR_EXPAND });
    expect(expand.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(expand);
    await waitFor(() => expect(api.saveUiState).toHaveBeenCalledWith({ desktopSidebarCollapsed: false }));
  });

  it('restores a persisted collapsed sidebar', async () => {
    mockApi({ getUiState: vi.fn(async () => ({ desktopSidebarCollapsed: true })) });
    await renderDesktop();
    expect(await screen.findByRole('button', { name: TEXT.DESKTOP_SIDEBAR_EXPAND })).toBeTruthy();
  });

  it('wires Ctrl+F to search, Ctrl+N to a new chat, and Ctrl+B to toggle the sidebar', async () => {
    const api = mockApi();
    await renderDesktop();
    fireEvent.keyDown(document, { key: 'f', ctrlKey: true });
    expect(document.activeElement).toBe(screen.getByRole('searchbox', { name: TEXT.DESKTOP_SEARCH_LABEL }));

    const listCalls = api.getAllConversations.mock.calls.length;
    fireEvent.keyDown(document, { key: 'n', ctrlKey: true });
    await waitFor(() => expect(api.getAllConversations.mock.calls.length).toBeGreaterThan(listCalls));

    fireEvent.keyDown(document, { key: 'b', ctrlKey: true });
    await waitFor(() => expect(screen.queryByLabelText(TEXT.DESKTOP_CONVERSATIONS_LABEL)).toBeNull());
    fireEvent.keyDown(document, { key: 'b', ctrlKey: true });
    expect(await screen.findByLabelText(TEXT.DESKTOP_CONVERSATIONS_LABEL)).toBeTruthy();
  });

  it('routes sidebar nav entries to real surfaces', async () => {
    const api = mockApi();
    await renderDesktop();
    const nav = screen.getByRole('navigation', { name: TEXT.DESKTOP_NAV_LABEL });
    fireEvent.click(screen.getByRole('button', { name: TEXT.DESKTOP_NAV_MINI_APPS }));
    await waitFor(() => expect(api.onSettingsOpen).toHaveBeenCalledWith({ tab: 'apps' }));
    fireEvent.click(screen.getByRole('button', { name: TEXT.DESKTOP_NAV_MEMORY }));
    await waitFor(() => expect(api.onSettingsOpen).toHaveBeenCalledWith({ tab: 'tools', section: 'memories' }));
    fireEvent.click(screen.getByRole('button', { name: TEXT.DESKTOP_SETUP_GUIDE }));
    await waitFor(() => expect(api.onSettingsOpen).toHaveBeenCalledWith({ tab: 'api' }));
    expect(nav).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: TEXT.DESKTOP_NAV_COMMANDS }));
    await waitFor(() => {
      const textarea = screen.getByRole('textbox') as HTMLTextAreaElement;
      expect(textarea.value).toBe('/');
      expect(document.activeElement).toBe(textarea);
    });
  });

  it('searches conversations and messages in one field and opens a hit', async () => {
    const api = mockApi({
      getAllConversations: vi.fn(async () => [
        { id: 'c1', title: 'Cats', updatedAt: new Date().toISOString() },
      ]) as never,
      getConversationById: vi.fn(async () => ({
        id: 'c1',
        title: 'Cats',
        messages: [],
        createdAt: new Date(),
        updatedAt: new Date(),
      })),
      searchMessagesByContent: vi.fn(async () => [
        {
          id: 'm1',
          conversationId: 'c1',
          conversationTitle: 'Cats',
          role: 'user',
          snippet: 'my cat',
          createdAt: new Date().toISOString(),
        },
      ]),
    });
    await renderDesktop();
    const search = screen.getByRole('searchbox', { name: TEXT.DESKTOP_SEARCH_LABEL });
    fireEvent.change(search, { target: { value: 'cat' } });
    expect(await screen.findByText('my cat')).toBeTruthy();
    expect(screen.getByText(TEXT.DESKTOP_SEARCH_CONVERSATIONS)).toBeTruthy();
    expect(screen.getByText(TEXT.DESKTOP_SEARCH_MESSAGES_GROUP)).toBeTruthy();
    fireEvent.keyDown(search, { key: 'Enter' });
    await waitFor(() => expect(api.getConversationById).toHaveBeenCalledWith('c1'));
    expect((screen.getByRole('searchbox', { name: TEXT.DESKTOP_SEARCH_LABEL }) as HTMLInputElement).value).toBe('');
  });
});
