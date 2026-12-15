import { vi } from 'vitest';
import { DEFAULT_CONFIG, type AppConfig } from '@shared/config/AppConfig';
import type { Conversation, PersonaBootstrapView, PersonaView } from '@shared/types';
import type { TurnEvent } from '@shared/turns';

const NOW = new Date('2026-12-11T10:00:00.000Z');

export function makePersona(overrides: Partial<PersonaView> = {}): PersonaView {
  return {
    id: 'persona-general',
    key: 'desktop-general',
    scope: 'built-in',
    name: 'General assistant',
    description: 'Neutral, concise, tool-first guidance',
    icon: 'sparkles',
    accent: 'neutral',
    avatar: null,
    tags: [],
    status: 'published',
    copyable: true,
    imported: false,
    isDefault: true,
    currentVersionId: 'version-general-1',
    version: 1,
    responseLanguage: 'auto',
    locales: [],
    createdAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
    ...overrides,
  };
}

export const GENERAL = makePersona();
export const RESEARCH = makePersona({
  id: 'persona-research',
  key: 'desktop-research',
  name: 'Research',
  description: 'Source-first, longer-form synthesis',
  icon: 'compass',
  accent: 'ai',
  isDefault: false,
});
export const FOCUS = makePersona({
  id: 'persona-focus',
  key: 'desktop-focus',
  name: 'Focus',
  description: 'Terse, no side-quests',
  icon: 'focus',
  accent: 'primary',
  isDefault: false,
});
export const MINE = makePersona({
  id: 'persona-mine',
  key: 'user-mine',
  scope: 'user',
  name: 'My analyst',
  description: 'Short answers',
  icon: 'bot',
  accent: 'success',
  isDefault: false,
});
export const IMPORTED = makePersona({
  id: 'persona-imported',
  key: 'imported-1',
  scope: 'user',
  name: 'Custom (imported)',
  description: 'Imported from the custom instructions that predate personas.',
  icon: 'file-text',
  accent: 'neutral',
  imported: true,
  isDefault: false,
});

export function makeBootstrap(overrides: Partial<PersonaBootstrapView> = {}): PersonaBootstrapView {
  return {
    enabled: true,
    personas: [GENERAL, RESEARCH, FOCUS, MINE],
    defaultPersonaId: GENERAL.id,
    pinned: { personaId: null, locale: null },
    toolCatalog: [],
    unavailableTools: [],
    ...overrides,
  };
}

export function makeConversation(overrides: Partial<Conversation> = {}): Conversation {
  return {
    id: 'conv-1',
    title: 'Test conversation',
    createdAt: NOW,
    updatedAt: NOW,
    isArchived: false,
    metadata: {},
    personaId: null,
    personaLocale: null,
    messages: [
      { id: 'u1', role: 'user', content: 'hello', conversationId: 'conv-1', createdAt: NOW },
      {
        id: 'a1',
        role: 'assistant',
        content: 'Hello!',
        conversationId: 'conv-1',
        createdAt: NOW,
        parentId: 'u1',
        metadata: { outcome: 'ok', model: 'test-model' },
      },
    ],
    ...overrides,
  } as Conversation;
}

export function personaConfig(overrides: Partial<AppConfig['personas']> = {}): AppConfig {
  return {
    ...DEFAULT_CONFIG,
    personas: { enabled: true, defaultPersonaId: null, ...overrides },
  };
}

export interface PersonaHarnessOptions {
  bootstrap?: PersonaBootstrapView;
  conversation?: Conversation;
  extraConversations?: Conversation[];
  config?: AppConfig;
  startTurn?: (request: unknown) => Promise<unknown>;
}

export interface PersonaHarness {
  api: typeof window.electronAPI;
  emit: (event: TurnEvent) => void;
  emitPersonaDeleted: (personaId: string) => void;
  getConversation: () => Conversation;
  setBootstrap: (next: PersonaBootstrapView) => void;
  setStartTurn: (next: (request: unknown) => Promise<unknown>) => void;
  startTurn: ReturnType<typeof vi.fn>;
}

/**
 * Minimal ElectronAPI double shared by the persona UI tests. It keeps the
 * conversation rows mutable so bootstrap refreshes observe persisted pins.
 */
export function installPersonaHarness(options: PersonaHarnessOptions = {}): PersonaHarness {
  let bootstrap = options.bootstrap ?? makeBootstrap();
  const created = new Map<string, Conversation>();
  const extra = new Map<string, Conversation>(
    (options.extraConversations ?? []).map((conversation) => [conversation.id, conversation])
  );
  let active = (options.conversation ?? makeConversation()) as Conversation;
  const listeners: Array<(event: TurnEvent) => void> = [];
  const deletedListeners: Array<(payload: { personaId: string }) => void> = [];
  const startTurn = vi.fn(
    options.startTurn ?? (async () => ({ tempMessageId: 'turn_1', queued: false }))
  );

  const cloneConversation = (conversation: Conversation): Conversation =>
    ({
      ...conversation,
      metadata: { ...conversation.metadata },
      messages: conversation.messages.map((message) => ({ ...message })),
    }) as Conversation;

  const findConversation = (id: string): Conversation | null => {
    if (id === active.id) {
      return active;
    }
    return created.get(id) ?? extra.get(id) ?? null;
  };

  const api = {
    loadConfig: vi.fn(async () => options.config ?? personaConfig()),
    onConfigUpdate: vi.fn(() => () => {}),
    getConversationById: vi.fn(async (id: string) => {
      const conversation = findConversation(id);
      return conversation ? cloneConversation(conversation) : null;
    }),
    getAllConversations: vi.fn(async () => [
      cloneConversation(active),
      ...[...created.values()].map(cloneConversation),
      ...[...extra.values()].map(cloneConversation),
    ]),
    createConversation: vi.fn(async (title: string) => {
      const conversation = makeConversation({
        id: `conv-created-${created.size + 1}`,
        title,
        messages: [],
        metadata: {},
        personaId: null,
        personaLocale: null,
      });
      created.set(conversation.id, conversation);
      return cloneConversation(conversation);
    }),
    deleteConversation: vi.fn(async (id: string) => {
      created.delete(id);
      extra.delete(id);
    }),
    clearMessagesByConversation: vi.fn(async () => {}),
    getConversationTree: vi.fn(async () => ({ activeRootId: null, nodes: [] })),
    getPersonaBootstrap: vi.fn(async (conversationId?: string) => {
      const conversation = conversationId ? findConversation(conversationId) : null;
      return {
        ...bootstrap,
        personas: bootstrap.personas.map((persona) => ({ ...persona })),
        pinned: conversationId
          ? {
              personaId: conversation?.personaId ?? null,
              locale: conversation?.personaLocale ?? null,
            }
          : { ...bootstrap.pinned },
      };
    }),
    setConversationPersonaId: vi.fn(
      async (
        conversationId: string,
        input: { personaId: string; locale?: string | null }
      ) => {
        const conversation = findConversation(conversationId);
        if (!conversation) {
          return { ok: false as const, error: 'not_found' as const };
        }
        conversation.personaId = input.personaId;
        conversation.personaLocale = input.locale ?? null;
        return {
          ok: true as const,
          pin: { conversationId, personaId: input.personaId, locale: input.locale ?? null },
        };
      }
    ),
    setPersonaDefault: vi.fn(async (input: { personaId: string }) => {
      const personaId = input.personaId;
      bootstrap = {
        ...bootstrap,
        defaultPersonaId: personaId,
        personas: bootstrap.personas.map((persona) => ({ ...persona, isDefault: persona.id === personaId })),
      };
      return { ok: true, defaultPersonaId: personaId };
    }),
    duplicatePersona: vi.fn(async (personaId: string) => {
      const source = bootstrap.personas.find((persona) => persona.id === personaId);
      return {
        ok: true as const,
        persona: makePersona({
          id: 'persona-copy',
          key: 'user-copy',
          scope: 'user',
          name: `${source?.name ?? 'Persona'} copy`,
          isDefault: false,
        }),
      };
    }),
    startTurn,
    cancelTurn: vi.fn(async () => true),
    resumeTurn: vi.fn(async () => true),
    regenerateMessage: vi.fn(async () => ({ conversationId: 'conv-1', queued: false })),
    editMessage: vi.fn(async () => ({ conversationId: 'conv-1', queued: false })),
    selectMessage: vi.fn(async () => ({ conversationId: 'conv-1' })),
    onTurnEvent: vi.fn((callback: (event: TurnEvent) => void) => {
      listeners.push(callback);
      return () => {
        const index = listeners.indexOf(callback);
        if (index >= 0) {
          listeners.splice(index, 1);
        }
      };
    }),
    onPersonaDeleted: vi.fn((callback: (payload: { personaId: string }) => void) => {
      deletedListeners.push(callback);
      return () => {
        const index = deletedListeners.indexOf(callback);
        if (index >= 0) {
          deletedListeners.splice(index, 1);
        }
      };
    }),
    setConversationMetadata: vi.fn(async (id: string, metadata: Conversation['metadata']) => {
      const conversation = findConversation(id);
      if (conversation) {
        conversation.metadata = { ...metadata };
      }
      return conversation ? cloneConversation(conversation) : null;
    }),
    getToolCatalog: vi.fn(async () => []),
    searchMessagesByContent: vi.fn(async () => []),
    onSessionSync: vi.fn(() => () => {}),
    onLauncherNewConversation: vi.fn(() => () => {}),
    onLauncherToggleExpand: vi.fn(() => () => {}),
    onFocusInput: vi.fn(() => () => {}),
    onSettingsOpen: vi.fn(async () => {}),
    getUiState: vi.fn(async () => ({})),
    saveUiState: vi.fn(async () => {}),
    resizeWindow: vi.fn(),
    hideWindow: vi.fn(),
    minimizeWindow: vi.fn(async () => {}),
    openDesktop: vi.fn(async () => {}),
    toggleMaximizeWindow: vi.fn(async () => {}),
    readFromClipboard: vi.fn(async () => ''),
  } as unknown as typeof window.electronAPI;

  window.electronAPI = api;

  return {
    api,
    emit: (event: TurnEvent) => listeners.forEach((listener) => listener(event)),
    emitPersonaDeleted: (personaId: string) =>
      deletedListeners.forEach((listener) => listener({ personaId })),
    getConversation: () => active,
    setBootstrap: (next: PersonaBootstrapView) => {
      bootstrap = next;
    },
    setStartTurn: (next) => {
      startTurn.mockImplementation(next);
    },
    startTurn: startTurn as unknown as ReturnType<typeof vi.fn>,
  };
}
