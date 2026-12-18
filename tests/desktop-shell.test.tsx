// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeAll, vi } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { DesktopApp } from '@renderer/chat-react/DesktopApp';
import { DEFAULT_CONFIG } from '@shared/config/AppConfig';
import { TEXT } from '@shared/constants/text';
import axe from 'axe-core';
import { fixedInWindowShortcuts } from '@shared/shortcuts';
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
  entries: [
    {
      id: 'tool:translate',
      kind: 'tool',
      title: 'Translate',
      category: 'tools',
      aliases: ['tr', 'translate'],
      slash: 'tr',
      source: 'native',
      scopes: { palette: true, agent: false },
      args: [],
      toolName: 'translate',
    },
  ],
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

describe('desktop welcome stage and context bar', () => {
  it('shows the welcome hero with a setup CTA when no provider is configured', async () => {
    const api = mockApi();
    await renderDesktop();
    expect(screen.getByText(TEXT.DESKTOP_WELCOME_TITLE)).toBeTruthy();
    expect(screen.getByText(TEXT.DESKTOP_WELCOME_NO_MODEL)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: TEXT.DESKTOP_SETUP_CTA }));
    expect(await screen.findByRole('dialog', { name: TEXT.SETUP_WIZARD_TITLE })).toBeTruthy();
    expect(screen.getByText(TEXT.SETUP_WIZARD_STEP_PROVIDER)).toBeTruthy();
  });

  it('wires suggestion cards to insert a real command and focus the composer without sending', async () => {
    const api = mockApi();
    await renderDesktop();
    fireEvent.click(screen.getByRole('button', { name: new RegExp(TEXT.DESKTOP_SUGGESTION_WEB) }));
    await waitFor(() => {
      const input = screen.getByRole('textbox') as HTMLTextAreaElement;
      expect(input.value).toBe('/web ');
      expect(document.activeElement).toBe(input);
    });
    expect(api.startTurn).not.toHaveBeenCalled();
  });

  it('shows model and persona context in the hero subtitle and the context bar controls', async () => {
    const provider = {
      ...DEFAULT_CONFIG.providers[0],
      apiKeyHint: 'sk-…1234',
      availableModels: [{ id: 'gpt-4o', name: 'GPT-4o' }],
    };
    mockApi({
      loadConfig: vi.fn(async () => ({
        ...DEFAULT_CONFIG,
        providers: [provider],
        defaultChatModelId: `provider-model:${JSON.stringify([provider.id, 'gpt-4o'])}`,
      })),
    });
    await renderDesktop();
    expect(screen.getAllByText(/GPT-4o/).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: TEXT.DESKTOP_RUN_SETUP_GUIDE })).toBeTruthy();
    const bar = screen.getByRole('group', { name: TEXT.DESKTOP_CONTEXT_BAR_LABEL });
    expect(bar).toBeTruthy();
    expect(bar.textContent).toContain('GPT-4o');
    const speak = screen.getByRole('button', { name: TEXT.INSPECTOR_SPEAK });
    expect(speak.getAttribute('aria-pressed')).toBe('false');
  });
});


describe('desktop shell accessibility and shortcut registry', () => {
  it('lists the desktop shortcuts in the shared in-window registry', () => {
    const byKeys = new Map(fixedInWindowShortcuts().map((entry) => [entry.keys, entry.label]));
    expect(byKeys.get('Ctrl+F')).toBe(TEXT.HOTKEYS_FIXED_DESKTOP_SEARCH);
    expect(byKeys.get('Ctrl+N')).toBe(TEXT.HOTKEYS_FIXED_DESKTOP_NEW);
    expect(byKeys.get('Ctrl+B')).toBe(TEXT.HOTKEYS_FIXED_DESKTOP_SIDEBAR);
  });

  it('has axe-clean collapsed rail, context panel tabs, search results and palette states', async () => {
    mockApi({
      getOnboardingStatus: undefined as never,
      getAllConversations: vi.fn(async () => [
        { id: 'c1', title: 'Today chat', updatedAt: new Date().toISOString() },
      ]) as never,
    });
    const { container } = render(<DesktopApp />);
    await screen.findByRole('textbox');

    fireEvent.click(screen.getByRole('button', { name: TEXT.DESKTOP_SIDEBAR_COLLAPSE }));
    expect(await screen.findByRole('button', { name: TEXT.DESKTOP_SIDEBAR_EXPAND })).toBeTruthy();
    expect((await axe.run(container)).violations.map((violation) => violation.id)).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: TEXT.DESKTOP_SIDEBAR_EXPAND }));

    fireEvent.click(screen.getByRole('button', { name: TEXT.DESKTOP_SHOW_INSPECTOR }));
    expect(await screen.findByRole('tab', { name: TEXT.INSPECTOR_TAB_SESSION })).toBeTruthy();
    for (const tabLabel of [TEXT.INSPECTOR_TAB_ACTIVITY, TEXT.INSPECTOR_TAB_TOOLS]) {
      fireEvent.click(screen.getByRole('tab', { name: tabLabel }));
      expect((await axe.run(container)).violations.map((violation) => violation.id)).toEqual([]);
    }

    const search = screen.getByRole('searchbox', { name: TEXT.DESKTOP_SEARCH_LABEL });
    fireEvent.change(search, { target: { value: 'cat' } });
    expect((await axe.run(container)).violations.map((violation) => violation.id)).toEqual([]);
    fireEvent.change(search, { target: { value: '' } });

    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: '/' } });
    await screen.findByRole('listbox', { name: /commands/i });
    expect((await axe.run(container)).violations.map((violation) => violation.id)).toEqual([]);
  });
});
