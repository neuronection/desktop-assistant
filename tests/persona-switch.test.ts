import { describe, it, expect, vi } from 'vitest';
import { TurnManager, type TurnManagerDeps } from '@main/turns/TurnManager';
import type { AssistantEvent, AssistantRunner, AssistantTurnInput } from '@main/ai/graphs/assistant';
import type { PersonaTurnSnapshot } from '@main/ai/personas/types';
import type { PersonaService } from '@main/services/PersonaService';
import { MessageRole } from '@shared/database-types';
import { personaPromptHash } from '@main/ai/personas/hash';
import type { Message } from '@shared/database-types';
import type { LLMProvider } from '@shared/types';
import type { TurnEvent } from '@shared/turns';
import type { TurnMetadata } from '@shared/schema/turnMetadata';

const provider = {
  id: 'p1',
  systemPrompt: 'Provider prompt.',
  availableModels: [
    { id: 'test-model', name: 'Test Model', providerType: 'openai', providerId: 'p1' },
  ],
} as unknown as LLMProvider;

const NOW = new Date('2026-12-11T10:00:00.000Z');
const boundToolKeys = ['echo'];

function snapshot(overrides: Partial<PersonaTurnSnapshot> = {}): PersonaTurnSnapshot {
  return {
    personaId: 'persona-1',
    personaKey: 'desktop-general',
    personaName: 'General assistant',
    description: '',
    scope: 'built-in',
    status: 'published',
    versionId: 'version-1',
    version: 1,
    locale: 'en',
    defaultLocale: 'en',
    templateEngine: 'restricted',
    overlay: 'Be concise.',
    responseLanguage: 'auto',
    languageNotes: '',
    contentHash: 'a'.repeat(64),
    cacheKey: 'version-1:en:' + 'a'.repeat(64),
    variableSnapshot: {},
    toolRules: [],
    alwaysSkillKeys: [],
    skillDefaults: [],
    fallback: null,
    ...overrides,
  };
}

function fakePersonas(result: PersonaTurnSnapshot | null = snapshot()) {
  const resolveForTurn = vi.fn(async () => result);
  const resolveOverride = vi.fn(async () => result ?? snapshot());
  return {
    resolveForTurn,
    resolveOverride,
    asDeps: { resolveForTurn, resolveOverride } as unknown as Pick<
      PersonaService,
      'resolveForTurn' | 'resolveOverride'
    >,
  };
}

function scriptRunner(events: AssistantEvent[], captured: AssistantTurnInput[]): AssistantRunner {
  return {
    getToolCount: async () => 2,
    async *run(input): AsyncGenerator<AssistantEvent, void, unknown> {
      captured.push(input);
      for (const event of events) {
        yield event;
      }
    },
  };
}

function makeDeps(
  overrides: Partial<TurnManagerDeps> = {},
  conversation: Record<string, unknown> = { id: 'conv_existing', title: 'Chat', metadata: {} }
) {
  const events: TurnEvent[] = [];
  const messages: { content: string; role: MessageRole; metadata?: unknown; error?: string }[] = [];
  const executeDirect = vi.fn(async () => ({ ok: true, text: 'ran', images: [], durationMs: 1 }));
  const deps: TurnManagerDeps = {
    conversations: {
      async createConversation() {
        return { id: 'conv_created' };
      },
      async conversationExists(id: string) {
        return id === 'conv_existing';
      },
      async getConversationById(id: string) {
        return id === 'conv_existing' ? (conversation as never) : null;
      },
      async updateConversation() {
        return undefined;
      },
    },
    messages: {
      async createMessage(content, role, _conversationId, _attachments, error, metadata) {
        const recorded = { content, role, error, metadata };
        messages.push(recorded);
        return recorded;
      },
      deleteMessage: vi.fn(async (_id: string) => undefined),
      async getMessagesByConversation(conversationId: string): Promise<Message[]> {
        return [
          {
            id: 'u1',
            content: 'hello',
            role: MessageRole.USER,
            conversationId,
            createdAt: NOW,
            attachments: [],
          } as Message,
        ];
      },
    },
    getConfig: () =>
      ({
        language: 'en',
        providers: [provider],
        personas: { enabled: true, defaultPersonaId: null },
      }) as unknown as ReturnType<TurnManagerDeps['getConfig']>,
    resolveKey: async () => 'sk-test',
    gateway: {
      async *chatStream() {
        yield 'unused';
      },
    },
    tools: {
      riskFor: async (name) =>
        name === 'echo' || name === 'web_fetch' ? 'read-only' : undefined,
      summarizeFor: (name) => `Run ${name}`,
      editableArgs: () => false,
      personaTools: () => ({
        candidates: [
          {
            key: 'echo',
            category: 'system',
            risk: 'read-only',
            internal: false,
            personaSelectable: true,
            alwaysOn: false,
            defaultEnabled: true,
          },
          {
            key: 'web_fetch',
            category: 'network',
            risk: 'read-only',
            internal: false,
            personaSelectable: true,
            alwaysOn: false,
            defaultEnabled: true,
          },
        ],
        isEntitled: () => true,
      }),
      executeDirect,
    },
    broadcast: (event: TurnEvent) => {
      events.push(event);
    },
    ...overrides,
  };
  return { deps, events, messages, executeDirect };
}

const request = {
  conversationId: 'conv_existing',
  content: 'look around',
  modelId: 'test-model',
  providerId: 'p1',
};

async function waitForFinished(events: TurnEvent[]): Promise<void> {
  await vi.waitFor(() => {
    expect(events.at(-1)?.phase).toMatch(/finished|failed/);
  });
}

describe('plan 87d turn integration', () => {
  it('resolves once, passes the frozen persona/bound set to the agent, and records attribution', async () => {
    const personas = fakePersonas(snapshot({ toolRules: [{ toolKey: 'echo', mode: 'allow' }] }));
    const captured: AssistantTurnInput[] = [];
    const runner = scriptRunner([{ type: 'final', text: 'done' }], captured);
    const { deps, events, messages } = makeDeps({ agent: runner, personas: personas.asDeps });

    const manager = new TurnManager(deps);
    await manager.start(request);
    await waitForFinished(events);

    expect(personas.resolveForTurn).toHaveBeenCalledTimes(1);
    expect(personas.resolveForTurn.mock.calls[0][0]).toMatchObject({
      conversation: { id: 'conv_existing', personaId: null },
      now: expect.any(Date),
    });
    expect(captured[0].persona).toMatchObject({ personaId: 'persona-1', overlay: 'Be concise.' });
    expect(captured[0].boundToolKeys).toEqual(boundToolKeys);
    expect(captured[0].personaAttribution).toMatchObject({
      personaId: 'persona-1',
      personaVersionId: 'version-1',
      personaLocale: 'en',
      promptHash: 'a'.repeat(64),
      personaContentHash: 'a'.repeat(64),
      boundToolKeys,
    });

    const metadata = messages[1]?.metadata as TurnMetadata;
    expect(metadata.model).toBe('test-model');
    expect(metadata.persona).toMatchObject({
      personaId: 'persona-1',
      personaVersionId: 'version-1',
      personaLocale: 'en',
      personaName: 'General assistant',
      promptHash: 'a'.repeat(64),
      personaContentHash: 'a'.repeat(64),
      boundToolKeys,
      toolPolicyHash: expect.stringMatching(/^[a-f0-9]{64}$/),
    });
  });

  it('fails closed with an empty bound set when the native persona catalog is missing', async () => {
    const personas = fakePersonas(snapshot());
    const captured: AssistantTurnInput[] = [];
    const runner = scriptRunner([{ type: 'final', text: 'done' }], captured);
    const { deps, events } = makeDeps({ agent: runner, personas: personas.asDeps });
    delete deps.tools?.personaTools;

    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    try {
      const manager = new TurnManager(deps);
      await manager.start(request);
      await waitForFinished(events);

      expect(captured[0].boundToolKeys).toEqual([]);
      expect(captured[0].personaAttribution?.boundToolKeys).toEqual([]);
      expect(info.mock.calls.flat().join('\n')).toContain('"type":"catalog_unavailable"');
    } finally {
      info.mockRestore();
    }
  });

  it('hashes the composed message list, not only the version content hash', () => {
    const first = personaPromptHash([
      { role: 'system', content: 'You are concise.' },
      { role: 'user', content: 'hello' },
    ]);
    const changed = personaPromptHash([
      { role: 'system', content: 'You are verbose.' },
      { role: 'user', content: 'hello' },
    ]);
    const reordered = personaPromptHash([
      { role: 'user', content: 'hello' },
      { role: 'system', content: 'You are concise.' },
    ]);
    expect(changed).not.toBe(first);
    expect(reordered).not.toBe(first);
    expect(first).toMatch(/^[a-f0-9]{64}$/);
  });

  it('includes attachment parts, so two different screenshots do not collide', () => {
    const withImage = (url: string) => [
      {
        role: 'user',
        content: [
          { type: 'text', text: 'what is wrong here?' },
          { type: 'image_url', image_url: { url } },
        ],
      },
    ];
    expect(personaPromptHash(withImage('data:image/png;base64,AAAA'))).not.toBe(
      personaPromptHash(withImage('data:image/png;base64,BBBB'))
    );
  });

  it('uses the pinned conversation persona, not the default chain', async () => {
    const personas = fakePersonas(snapshot({ personaId: 'pinned', personaName: 'Pinned' }));
    const captured: AssistantTurnInput[] = [];
    const runner = scriptRunner([{ type: 'final', text: 'done' }], captured);
    const { deps, events } = makeDeps(
      { agent: runner, personas: personas.asDeps },
      { id: 'conv_existing', title: 'Chat', metadata: {}, personaId: 'pinned', personaLocale: 'el' }
    );

    const manager = new TurnManager(deps);
    await manager.start(request);
    await waitForFinished(events);

    expect(personas.resolveForTurn.mock.calls[0][0]).toMatchObject({
      conversation: { personaId: 'pinned', personaLocale: 'el' },
    });
  });

  it('denies a persona-hidden native tool on the direct path before approval/execution', async () => {
    const personas = fakePersonas(snapshot({ toolRules: [{ toolKey: 'echo', mode: 'allow' }] }));
    const { deps, events, messages, executeDirect } = makeDeps({ personas: personas.asDeps });

    const manager = new TurnManager(deps);
    await manager.start({
      conversationId: 'conv_existing',
      content: 'fetch',
      directTool: { name: 'web_fetch', args: { url: 'https://example.com' } },
    });
    await waitForFinished(events);

    expect(executeDirect).not.toHaveBeenCalled();
    expect(events.some((event) => event.phase === 'interrupt')).toBe(false);
    const assistant = messages.at(-1);
    expect(assistant?.error).toBe('Tool is not available in this persona.');
  });

  it('passes the frozen bound set to direct execution for an allowed tool', async () => {
    const personas = fakePersonas(snapshot({ toolRules: [{ toolKey: 'echo', mode: 'allow' }] }));
    const { deps, events, executeDirect } = makeDeps({ personas: personas.asDeps });

    const manager = new TurnManager(deps);
    await manager.start({
      conversationId: 'conv_existing',
      content: 'echo',
      directTool: { name: 'echo', args: { text: 'hi' } },
    });
    await waitForFinished(events);

    expect(executeDirect).toHaveBeenCalledTimes(1);
    const ctx = executeDirect.mock.calls[0][2] as { boundToolKeys?: ReadonlySet<string> };
    expect(ctx.boundToolKeys).toEqual(new Set(['echo']));
  });

  it('composes the same one-system-message prompt on the non-agent stream path', async () => {
    const personas = fakePersonas(snapshot({ overlay: 'Be a research assistant.' }));
    const { deps, events } = makeDeps({ personas: personas.asDeps });
    const calls: { messages: { role: string; content: unknown }[]; persona?: unknown }[] = [];
    deps.gateway = {
      async *chatStream(input) {
        calls.push(input as never);
        yield 'streamed answer';
      },
    } as never;

    const manager = new TurnManager(deps);
    await manager.start(request);
    await waitForFinished(events);

    expect(calls).toHaveLength(1);
    const messages = calls[0].messages;
    expect(messages[0].role).toBe('system');
    const system = String(messages[0].content);
    expect(system).toContain('Be a research assistant.');
    expect(system).toContain('Applies only to tone, role and behavior.');
    expect(messages.filter((message) => message.role === 'system')).toHaveLength(1);
    expect(calls[0].persona).toMatchObject({ personaId: 'persona-1' });
  });

  it('regenerate keeps the target turn persona/version from its attribution', async () => {
    const personas = fakePersonas(snapshot({ personaId: 'new', personaName: 'New persona' }));
    const captured: AssistantTurnInput[] = [];
    const runner = scriptRunner([{ type: 'final', text: 'done' }], captured);
    const { deps, events } = makeDeps({ agent: runner, personas: personas.asDeps });
    deps.messages.getMessageTree = async () => ({
      activeRootId: 'u1',
      nodes: [
        { id: 'u1', content: 'hello', role: MessageRole.USER, conversationId: 'conv_existing', createdAt: NOW },
        {
          id: 'm_old',
          content: 'old reply',
          role: MessageRole.ASSISTANT,
          conversationId: 'conv_existing',
          createdAt: NOW,
          metadata: {
            outcome: 'ok',
            persona: {
              personaId: 'old-persona',
              personaVersionId: 'old-version',
              personaLocale: 'en',
              personaName: 'Old persona',
              promptHash: 'b'.repeat(64),
              boundToolKeys: ['echo'],
              toolPolicyHash: 'c'.repeat(64),
            },
          },
        },
      ] as Message[],
    });

    const manager = new TurnManager(deps);
    await manager.start({
      ...request,
      branch: { kind: 'regenerate', userMessageId: 'u1', branchedFrom: 'm_old' },
    });
    await waitForFinished(events);

    expect(personas.resolveForTurn).not.toHaveBeenCalled();
    expect(personas.resolveOverride).toHaveBeenCalledTimes(1);
    expect(personas.resolveOverride.mock.calls[0][0]).toMatchObject({
      override: {
        personaId: 'old-persona',
        versionId: 'old-version',
        locale: 'en',
      },
    });
  });

  it('keeps the legacy metadata.systemPrompt path when persona resolution returns null', async () => {
    const personas = fakePersonas(null);
    const captured: AssistantTurnInput[] = [];
    const runner = scriptRunner([{ type: 'final', text: 'done' }], captured);
    const { deps, events } = makeDeps(
      { agent: runner, personas: personas.asDeps },
      { id: 'conv_existing', title: 'Chat', metadata: { systemPrompt: 'Legacy custom text.' } }
    );

    const manager = new TurnManager(deps);
    await manager.start(request);
    await waitForFinished(events);

    expect(captured[0].persona).toBeUndefined();
    expect(captured[0].systemPromptOverride).toContain('Legacy custom text.');
    expect(captured[0].boundToolKeys).toBeUndefined();
  });

  it('fails closed with a typed message when a pinned persona is tombstoned', async () => {
    const personas = fakePersonas(null);
    personas.resolveForTurn.mockRejectedValueOnce(new Error('This persona is no longer available. Choose another persona to continue.'));
    const { deps } = makeDeps({ personas: personas.asDeps });

    const manager = new TurnManager(deps);
    await expect(manager.start(request)).rejects.toThrow(/Choose another persona/);
  });

  it('rolls back the persisted user message when the persona refuses the turn', async () => {
    const personas = fakePersonas(null);
    personas.resolveForTurn.mockRejectedValueOnce(new Error('This persona is no longer available. Choose another persona to continue.'));
    const { deps } = makeDeps({ personas: personas.asDeps });

    const manager = new TurnManager(deps);
    await expect(manager.start(request)).rejects.toThrow(/Choose another persona/);
    expect(deps.messages.deleteMessage).toHaveBeenCalledTimes(1);
  });
});
