// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeAll, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import axe from 'axe-core';
import { ChatApp } from '@renderer/chat-react/ChatApp';
import { AppConfig, DEFAULT_CONFIG, mergeWithDefaults } from '@shared/config/AppConfig';
import { modelSelectionKey } from '@shared/ai/tasks';
import { LLMProviderType, type LLMProvider } from '@shared/types';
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

const provider: LLMProvider = {
  ...DEFAULT_CONFIG.providers[0],
  id: 'provider-openai',
  name: 'OpenAI',
  type: LLMProviderType.OPENAI,
  apiKeyHint: 'sk-…1234',
  availableModels: [
    {
      id: 'gpt-4o',
      name: 'GPT-4o',
      providerId: 'provider-openai',
      providerType: LLMProviderType.OPENAI,
      caps: ['text', 'tools'],
    },
    {
      id: 'gpt-4o-mini',
      name: 'GPT-4o mini',
      providerId: 'provider-openai',
      providerType: LLMProviderType.OPENAI,
      caps: ['text', 'tools'],
    },
  ],
  customModels: [],
};

function configuredConfig(): AppConfig {
  return mergeWithDefaults({
    ...DEFAULT_CONFIG,
    providers: [provider],
    defaultProviderId: provider.id,
    defaultChatModelId: modelSelectionKey(provider.id, 'gpt-4o'),
    taskAssignments: { ...DEFAULT_CONFIG.taskAssignments, chat: modelSelectionKey(provider.id, 'gpt-4o') },
  });
}

function mockApi(config: AppConfig) {
  const conversation = {
    id: 'conv-1',
    title: 'Chat',
    messages: [],
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  const api = {
    loadConfig: vi.fn(async () => config),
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
    onFocusInput: vi.fn(() => () => {}),
    onLauncherSetMode: vi.fn(() => () => {}),
    setConversationMetadata: vi.fn(async () => {}),
    getToolCatalog: vi.fn(async () => []),
    clipboardChanged: vi.fn(async () => ({ changed: false })),
    requestSetupWizard: vi.fn(async () => true),
  };
  window.electronAPI = api as unknown as typeof window.electronAPI;
  return api;
}

describe('compact launcher model selection', () => {
  it('shows the active model and switches models in flow without clipping', async () => {
    const api = mockApi(configuredConfig());
    const { container } = render(<ChatApp onThemeChange={vi.fn()} />);
    await screen.findByRole('textbox');
    const sync = window.electronAPI.onSessionSync as unknown as ReturnType<typeof vi.fn>;
    const syncHandler = sync.mock.calls[0]?.[0] as ((id: string) => void) | undefined;
    syncHandler?.('conv-1');
    const chip = await screen.findByTestId('launcher-model-button');
    await waitFor(() => expect(chip.textContent).toContain('GPT-4o'));
    expect(chip.getAttribute('aria-label')).toContain('GPT-4o');

    fireEvent.click(chip);
    const list = await screen.findByRole('listbox', { name: TEXT.LAUNCHER_MODEL_PANEL_LABEL });
    expect((await axe.run(container)).violations.map((violation) => violation.id)).toEqual([]);
    const option = await screen.findByRole('option', { name: 'GPT-4o mini' });
    fireEvent.click(option);
    await waitFor(() =>
      expect(api.setConversationMetadata).toHaveBeenCalledWith(
        'conv-1',
        expect.objectContaining({ modelId: 'gpt-4o-mini', modelProviderId: provider.id })
      )
    );
    await waitFor(() => expect(screen.queryByRole('listbox', { name: TEXT.LAUNCHER_MODEL_PANEL_LABEL })).toBeNull());
    expect(list).toBeTruthy();
  });

  it('filters models by fuzzy search and closes on Escape', async () => {
    mockApi(configuredConfig());
    render(<ChatApp onThemeChange={vi.fn()} />);
    await screen.findByRole('textbox');
    const chip = await screen.findByTestId('launcher-model-button');
    fireEvent.click(chip);
    const search = await screen.findByRole('combobox', { name: TEXT.LAUNCHER_MODEL_SEARCH_LABEL });
    expect(search.getAttribute('placeholder')).toBe(TEXT.LAUNCHER_MODEL_SEARCH_PLACEHOLDER);

    fireEvent.change(search, { target: { value: 'mini' } });
    expect(screen.getByRole('option', { name: 'GPT-4o mini' })).toBeTruthy();
    expect(screen.queryByRole('option', { name: 'GPT-4o' })).toBeNull();

    fireEvent.change(search, { target: { value: 'zzz-no-match' } });
    expect(screen.getByText(TEXT.LAUNCHER_MODEL_NO_MATCHES)).toBeTruthy();
    expect(screen.queryByRole('option')).toBeNull();

    fireEvent.change(search, { target: { value: 'openai' } });
    expect(screen.getAllByRole('option')).toHaveLength(2);

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('combobox', { name: TEXT.LAUNCHER_MODEL_SEARCH_LABEL })).toBeNull());
    expect(document.activeElement).toBe(chip);
  });

  it('supports arrow-key navigation and Enter selection in the compact chooser', async () => {
    const api = mockApi(configuredConfig());
    render(<ChatApp onThemeChange={vi.fn()} />);
    await screen.findByRole('textbox');
    const sync = window.electronAPI.onSessionSync as unknown as ReturnType<typeof vi.fn>;
    const syncHandler = sync.mock.calls[0]?.[0] as ((id: string) => void) | undefined;
    syncHandler?.('conv-1');
    const chip = await screen.findByTestId('launcher-model-button');
    fireEvent.click(chip);
    const search = await screen.findByRole('combobox', { name: TEXT.LAUNCHER_MODEL_SEARCH_LABEL });
    const listId = search.getAttribute('aria-controls');
    expect(listId).toBeTruthy();
    expect(screen.getByRole('listbox', { name: TEXT.LAUNCHER_MODEL_PANEL_LABEL }).id).toBe(listId);
    const activeId = search.getAttribute('aria-activedescendant');
    expect(activeId).toBeTruthy();
    expect(document.getElementById(activeId as string)?.textContent).toContain('GPT-4o');
    expect(document.getElementById(activeId as string)?.getAttribute('aria-selected')).toBe('true');

    fireEvent.keyDown(search, { key: 'ArrowDown' });
    const nextId = search.getAttribute('aria-activedescendant');
    expect(nextId).not.toBe(activeId);
    expect(document.getElementById(nextId as string)?.textContent).toContain('GPT-4o mini');
    fireEvent.keyDown(search, { key: 'Home' });
    expect(search.getAttribute('aria-activedescendant')).toBe(activeId);
    fireEvent.keyDown(search, { key: 'End' });
    expect(search.getAttribute('aria-activedescendant')).toBe(nextId);
    fireEvent.keyDown(search, { key: 'Enter' });
    await waitFor(() =>
      expect(api.setConversationMetadata).toHaveBeenCalledWith(
        'conv-1',
        expect.objectContaining({ modelId: 'gpt-4o-mini', modelProviderId: provider.id })
      )
    );
    expect(document.activeElement).toBe(chip);
  });

  it('picks the first search result on Enter', async () => {
    const api = mockApi(configuredConfig());
    render(<ChatApp onThemeChange={vi.fn()} />);
    await screen.findByRole('textbox');
    const sync = window.electronAPI.onSessionSync as unknown as ReturnType<typeof vi.fn>;
    const syncHandler = sync.mock.calls[0]?.[0] as ((id: string) => void) | undefined;
    syncHandler?.('conv-1');
    fireEvent.click(await screen.findByTestId('launcher-model-button'));
    const search = await screen.findByRole('combobox', { name: TEXT.LAUNCHER_MODEL_SEARCH_LABEL });
    fireEvent.change(search, { target: { value: 'mini' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    await waitFor(() =>
      expect(api.setConversationMetadata).toHaveBeenCalledWith(
        'conv-1',
        expect.objectContaining({ modelId: 'gpt-4o-mini', modelProviderId: provider.id })
      )
    );
  });

  it('opens the setup guide instead of a menu when no provider is configured', async () => {
    const api = mockApi(mergeWithDefaults({ ...DEFAULT_CONFIG }));
    render(<ChatApp onThemeChange={vi.fn()} />);
    await screen.findByRole('textbox');
    const chip = await screen.findByTestId('launcher-model-button');
    expect(chip.textContent).toContain(TEXT.SETUP_CARD_TITLE);
    expect(chip.getAttribute('aria-label')).toBe(TEXT.SETUP_CARD_TITLE);
    expect(chip.getAttribute('aria-haspopup')).toBeNull();
    expect(chip.getAttribute('aria-expanded')).toBeNull();
    fireEvent.click(chip);
    await waitFor(() => expect(api.requestSetupWizard).toHaveBeenCalledWith('provider'));
    expect(screen.queryByRole('listbox', { name: TEXT.LAUNCHER_MODEL_PANEL_LABEL })).toBeNull();
  });
});
