import { describe, it, expect, vi } from 'vitest';
import { TurnManager, type TurnManagerDeps } from '@main/turns/TurnManager';
import { MessageRole } from '@shared/database-types';
import type { Message } from '@shared/database-types';
import { AiTask, type LLMProvider } from '@shared/types';
import { modelSelectionKey } from '@shared/ai/tasks';
import type { TurnEvent } from '@shared/turns';

const provider: LLMProvider = {
  id: 'p1',
  name: 'Test',
  type: 'openai' as unknown as LLMProvider['type'],
  apiKey: '',
  apiBase: 'http://localhost:11434/v1',
  availableModels: [
    { id: 'test-model', name: 'Test Model', providerType: 'openai' as unknown as LLMProvider['type'], providerId: 'p1' },
  ],
} as unknown as LLMProvider;

interface RecordedMessage {
  content: string;
  role: MessageRole;
  conversationId: string;
  attachments?: unknown;
  error?: string;
  metadata?: unknown;
}

function makeDeps(overrides: Partial<TurnManagerDeps> = {}) {
  const events: TurnEvent[] = [];
  const messages: RecordedMessage[] = [];
  const createdTitles: string[] = [];
  const sequence: string[] = [];
  const existingIds = new Set(['conv_existing']);

  const deps: TurnManagerDeps = {
    conversations: {
      async createConversation(title: string) {
        createdTitles.push(title);
        return { id: 'conv_created' };
      },
      async conversationExists(id: string) {
        return existingIds.has(id);
      },
    },
    messages: {
      async createMessage(
        content: string,
        role: MessageRole,
        conversationId: string,
        attachments?: unknown,
        error?: string,
        metadata?: unknown
      ) {
        const recorded = { content, role, conversationId, attachments, error, metadata };
        messages.push(recorded);
        sequence.push(`persist:${role}`);
        return recorded;
      },
      async getMessagesByConversation(conversationId: string): Promise<Message[]> {
        return [
          {
            id: 'm1',
            content: 'hello',
            role: MessageRole.USER,
            conversationId,
            createdAt: new Date(),
            attachments: [],
          } as Message,
        ];
      },
    },
    getConfig: () => ({ providers: [provider] }) as unknown as ReturnType<TurnManagerDeps['getConfig']>,
    resolveKey: async () => 'sk-test',
    gateway: {
      async *chatStream() {
        yield 'He';
        yield 'llo';
      },
    },
    broadcast: (event: TurnEvent) => {
      events.push(event);
      sequence.push(`event:${event.phase}`);
    },
    ...overrides,
  };

  return { deps, events, messages, createdTitles, sequence };
}

const request = {
  conversationId: 'conv_existing',
  content: 'hello there',
  modelId: 'test-model',
  providerId: 'p1',
};

function phases(events: TurnEvent[]): string[] {
  return events.map((event) => event.phase);
}

describe('provider-scoped chat routing', () => {
  const localProviders = [
    { ...provider, id: 'ollama-local', apiBase: 'http://127.0.0.1:11434/v1' },
    { ...provider, id: 'openjarvis-local', apiBase: 'http://127.0.0.1:8000/v1' },
  ].map((entry) => ({
    ...entry,
    availableModels: [{ ...provider.availableModels![0], id: 'qwen3:8b', providerId: entry.id }],
  }));

  it.each([
    ['Ollama request', 'ollama-local', undefined, undefined, 11434],
    ['OpenJarvis request', 'openjarvis-local', undefined, undefined, 8000],
    ['saved OpenJarvis selection', undefined, 'openjarvis-local', undefined, 8000],
    ['legacy conversation', undefined, '', undefined, 11434],
    ['qualified default assignment', undefined, undefined, 'openjarvis-local', 8000],
  ] as const)('routes %s to the right gateway', async (_label, requestProvider, savedProvider, assignmentProvider, port) => {
    const chatStream = vi.fn(async function* () { yield 'Synthetic response'; });
    const { deps, events, messages } = makeDeps({ gateway: { chatStream }, resolveKey: async () => "" });
    const configured = { providers: localProviders, taskAssignments: {
      [AiTask.CHAT]: assignmentProvider ? modelSelectionKey(assignmentProvider, 'qwen3:8b') : null,
    } } as ReturnType<TurnManagerDeps['getConfig']>;
    deps.getConfig = () => configured;
    if (savedProvider !== undefined) {
      deps.conversations.getConversationById = async () => ({
        id: request.conversationId,
        title: 'Synthetic',
        metadata: { modelId: 'qwen3:8b', ...(savedProvider ? { modelProviderId: savedProvider } : {}) },
      });
    }

    await new TurnManager(deps).start({
      conversationId: request.conversationId,
      content: 'Synthetic prompt',
      ...(requestProvider ? { modelId: 'qwen3:8b', providerId: requestProvider } : {}),
    });

    await vi.waitFor(() => expect(phases(events)).toContain('finished'));
    const selected = localProviders.find((entry) => entry.apiBase.includes(String(port)))!;
    expect(chatStream).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      modelId: 'qwen3:8b',
      provider: expect.objectContaining({ id: selected.id, apiBase: selected.apiBase }),
    }));
    expect(messages.at(-1)?.metadata).toMatchObject({ model: 'qwen3:8b', modelProviderId: selected.id });
  });

  it('creates a new conversation with its explicit model pair', async () => {
    const { deps, events } = makeDeps();
    const create = vi.spyOn(deps.conversations, 'createConversation');
    deps.getConfig = () => ({ providers: localProviders }) as ReturnType<TurnManagerDeps['getConfig']>;
    await new TurnManager(deps).start({
      conversationId: 'temp-synthetic',
      content: 'Synthetic prompt',
      modelId: 'qwen3:8b',
      providerId: 'openjarvis-local',
    });
    await vi.waitFor(() => expect(phases(events)).toContain('finished'));
    expect(create).toHaveBeenCalledWith('Synthetic prompt', {
      modelId: 'qwen3:8b',
      modelProviderId: 'openjarvis-local',
    });
  });

  it('does not fall back to a different provider when an explicitly selected provider disappears', async () => {
    const chatStream = vi.fn(async function* () { yield 'Unexpected'; });
    const { deps } = makeDeps({ gateway: { chatStream } });
    deps.getConfig = () => ({
      providers: [localProviders[0]],
      defaultChatModelId: 'qwen3:8b',
    }) as ReturnType<TurnManagerDeps['getConfig']>;
    await expect(new TurnManager(deps).start({
      ...request,
      modelId: 'qwen3:8b',
      providerId: 'openjarvis-local',
    })).rejects.toThrow(/belongs to a provider that is no longer configured/);
    expect(chatStream).not.toHaveBeenCalled();
  });

  it('names the stale saved override even when the renderer sends the same pair in the request', async () => {
    const chatStream = vi.fn(async function* () { yield 'Unexpected'; });
    const { deps } = makeDeps({ gateway: { chatStream } });
    deps.getConfig = () => ({ providers: [localProviders[0]] }) as ReturnType<TurnManagerDeps['getConfig']>;
    deps.conversations.getConversationById = async () => ({
      id: request.conversationId,
      title: 'Synthetic',
      metadata: { modelId: 'qwen3:8b', modelProviderId: 'gone-provider' },
    });
    await expect(new TurnManager(deps).start({
      conversationId: request.conversationId,
      content: 'Synthetic prompt',
      modelId: 'qwen3:8b',
      providerId: 'gone-provider',
    })).rejects.toThrow(/belongs to a provider that is no longer configured/);
    expect(chatStream).not.toHaveBeenCalled();
  });
});

describe('TurnManager', () => {
  it('runs a happy-path turn with ordered phases and persistence', async () => {
    const { deps, events, messages } = makeDeps();

    const manager = new TurnManager(deps);
    await manager.start(request);

    await vi.waitFor(() => {
      expect(phases(events)).toContain('finished');
    });

    expect(phases(events).slice(0, 5)).toEqual(['queued', 'thinking', 'streaming', 'streaming', 'finished']);
    const seqs = events.map((event) => event.seq);
    expect(seqs[0]).toBe(1);
    expect(new Set(seqs).size).toBe(seqs.length);
    expect(seqs).toEqual([...seqs].sort((a, b) => a - b));

    const firstDelta = events.find((event) => event.phase === 'streaming');
    expect(firstDelta?.delta).toBe('He');
    expect(firstDelta?.step).toMatchObject({ phase: 'thinking', endedAt: expect.any(Number) });

    const finished = events.at(-1);
    expect(finished).toMatchObject({ model: 'test-model', durationMs: expect.any(Number) });
    expect(finished?.steps?.[0]).toMatchObject({ phase: 'thinking' });

    expect(messages[0]).toMatchObject({ role: MessageRole.USER, conversationId: 'conv_existing', content: 'hello there' });
    expect(messages[1]).toMatchObject({ role: MessageRole.ASSISTANT, content: 'Hello' });
    expect((messages[1].metadata as { outcome: string }).outcome).toBe('ok');
  });

  it('broadcasts terminal phases only after the assistant message is persisted', async () => {
    const { deps, sequence } = makeDeps();
    const manager = new TurnManager(deps);
    await manager.start(request);

    await vi.waitFor(() => {
      expect(sequence).toContain('event:finished');
    });

    expect(sequence.indexOf('persist:assistant')).toBeGreaterThan(-1);
    expect(sequence.indexOf('persist:assistant')).toBeLessThan(sequence.indexOf('event:finished'));
  });

  it('broadcasts the failed phase only after the error message is persisted', async () => {
    const { deps, sequence } = makeDeps({
      gateway: {
        async *chatStream() {
          yield 'par';
          throw new Error('boom');
        },
      },
    });
    const manager = new TurnManager(deps);
    await manager.start(request);

    await vi.waitFor(() => {
      expect(sequence).toContain('event:failed');
    });

    expect(sequence.indexOf('persist:assistant')).toBeLessThan(sequence.indexOf('event:failed'));
  });

  it('creates the conversation for temp ids and truncates the title', async () => {
    const { deps, createdTitles } = makeDeps();
    const manager = new TurnManager(deps);
    await manager.start({ ...request, conversationId: 'temp-abc', content: 'x'.repeat(60) });

    await vi.waitFor(() => {
      expect(manager.isActive()).toBe(false);
    });
    expect(createdTitles).toEqual(['x'.repeat(40) + '...']);
  });

  it('rejects unresolvable models without emitting events', async () => {
    const missing = makeDeps({ getConfig: () => ({ providers: [] }) as unknown as ReturnType<TurnManagerDeps['getConfig']> });
    await expect(new TurnManager(missing.deps).start(request)).rejects.toThrow(/belongs to a provider that is no longer configured/);
    expect(missing.events).toEqual([]);

    const bare = makeDeps({ getConfig: () => ({ providers: [] }) as unknown as ReturnType<TurnManagerDeps['getConfig']> });
    await expect(new TurnManager(bare.deps).start({
      conversationId: 'conv_existing',
      content: 'hello there',
      modelId: 'test-model',
    })).rejects.toThrow(/No model is assigned/);

    const noKey = makeDeps({
      resolveKey: async () => '',
      getConfig: () => ({ providers: [{ ...provider, apiBase: 'https://api.example.test/v1' }] }) as ReturnType<TurnManagerDeps['getConfig']>,
    });
    await expect(new TurnManager(noKey.deps).start(request)).rejects.toThrow(/API key/);
    expect(noKey.events).toEqual([]);
  });

  it('routes a LAN-local provider that has no key', async () => {
    const chatStream = vi.fn(async function* () { yield 'Synthetic response'; });
    const lan = {
      ...provider,
      id: 'lan-local',
      apiBase: 'http://192.168.1.50:8000/v1',
      availableModels: [{ ...provider.availableModels![0], providerId: 'lan-local' }],
    };
    const { deps, events } = makeDeps({ gateway: { chatStream }, resolveKey: async () => '' });
    deps.getConfig = () => ({ providers: [lan] }) as ReturnType<TurnManagerDeps['getConfig']>;
    await new TurnManager(deps).start({ ...request, modelId: 'test-model', providerId: 'lan-local' });
    await vi.waitFor(() => expect(phases(events)).toContain('finished'));
    expect(chatStream).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      provider: expect.objectContaining({ id: 'lan-local' }),
    }));
  });

  it('names a stale saved conversation override instead of the generic message', async () => {
    const chatStream = vi.fn(async function* () { yield 'Unexpected'; });
    const { deps, events } = makeDeps({ gateway: { chatStream }, resolveKey: async () => '' });
    deps.getConfig = () => ({ providers: [provider] }) as ReturnType<TurnManagerDeps['getConfig']>;
    deps.conversations.getConversationById = async () => ({
      id: request.conversationId,
      title: 'Synthetic',
      metadata: { modelId: 'gone-model', modelProviderId: 'p1' },
    });
    await expect(new TurnManager(deps).start({
      conversationId: request.conversationId,
      content: 'Synthetic prompt',
    })).rejects.toThrow(/gone-model.*no longer available on/);
    expect(chatStream).not.toHaveBeenCalled();
    expect(events).toEqual([]);
  });

  it('queues a second start on the same conversation and allows a fresh turn after completion', async () => {
    const { deps } = makeDeps();
    const manager = new TurnManager(deps);
    await manager.start(request);
    await expect(manager.start(request)).resolves.toMatchObject({ queued: true });
    await vi.waitFor(() => {
      expect(manager.isActive()).toBe(false);
    });
    await expect(manager.start(request)).resolves.toMatchObject({ queued: false });
  });

  it('reuses the queued turn id through drain so HUD/trace events match', async () => {
    let release: (() => void) | null = null;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let calls = 0;
    const chatStream = async function* () {
      calls += 1;
      if (calls === 1) {
        await gate;
        yield 'first';
      } else {
        yield 'second';
      }
    };
    const { deps, events } = makeDeps({ gateway: { chatStream } });
    const manager = new TurnManager(deps);
    await manager.start(request);
    const queued = await manager.start(request);
    expect(queued.queued).toBe(true);
    release?.();
    await vi.waitFor(() => expect(events.filter((event) => event.phase === 'finished')).toHaveLength(2));
    const queuedEvents = events.filter((event) => event.tempMessageId === queued.tempMessageId);
    expect(queuedEvents.some((event) => event.phase === 'queued')).toBe(true);
    expect(queuedEvents.some((event) => event.phase === 'finished')).toBe(true);
  });

  it('emits failed and notifies when a queued turn cannot start', async () => {
    let checks = 0;
    const notify = vi.fn();
    const { deps, events } = makeDeps({
      budgetCheck: async () => (++checks <= 2 ? { ok: true as const } : { ok: false as const, reason: 'daily' as const }),
      notify,
    });
    const manager = new TurnManager(deps);
    await manager.start(request);
    const queued = await manager.start(request);
    await vi.waitFor(() =>
      expect(events.some((event) => event.tempMessageId === queued.tempMessageId && event.phase === 'failed')).toBe(true)
    );
    expect(notify).toHaveBeenCalledWith(expect.any(String), expect.stringMatching(/budget/i));
  });

  it('turns a failed assistant persistence into a terminal failed event', async () => {
    const { deps, events } = makeDeps();
    const originalCreate = deps.messages.createMessage.bind(deps.messages);
    deps.messages.createMessage = (async (...args: Parameters<typeof originalCreate>) => {
      if (args[1] === MessageRole.ASSISTANT) {
        throw new Error('disk full');
      }
      return originalCreate(...args);
    }) as typeof deps.messages.createMessage;
    const manager = new TurnManager(deps);
    await manager.start(request);
    await vi.waitFor(() => expect(events.at(-1)?.phase).toBe('failed'));
    expect(events.some((event) => event.phase === 'finished')).toBe(false);
    expect(events.at(-1)?.error).toContain('could not be saved');
  });

  it('uses generic notification bodies by default and reply previews only when opted in', async () => {
    const notify = vi.fn();
    const generic = makeDeps({ notify });
    await new TurnManager(generic.deps).start(request);
    await vi.waitFor(() => expect(generic.events.at(-1)?.phase).toBe('finished'));
    expect(notify).toHaveBeenCalledWith('Turn complete', 'Your response is ready.');

    const previewNotify = vi.fn();
    const preview = makeDeps({ notify: previewNotify });
    preview.deps.getConfig = () => ({ providers: [provider], behavior: { notifyPreview: true } }) as ReturnType<TurnManagerDeps['getConfig']>;
    await new TurnManager(preview.deps).start(request);
    await vi.waitFor(() => expect(preview.events.at(-1)?.phase).toBe('finished'));
    expect(previewNotify).toHaveBeenCalledWith('Turn complete', 'Hello');
  });

  it('aborts a hung stream turn on the wall clock and fails it', async () => {
    const chatStream = async function* (input: { signal?: AbortSignal }) {
      await new Promise<void>((_resolve, reject) => {
        input.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
      });
      yield 'never';
    };
    const { deps, events } = makeDeps({ gateway: { chatStream }, wallClockMs: 30 });
    const manager = new TurnManager(deps);
    await manager.start(request);
    await vi.waitFor(() => expect(events.at(-1)?.phase).toBe('failed'));
    expect(events.at(-1)?.error).toMatch(/time budget/);
  });

  it('reports failure and persists an error message', async () => {
    const { deps, events, messages } = makeDeps({
      gateway: {
        async *chatStream() {
          yield 'par';
          throw new Error('boom');
        },
      },
    });

    const manager = new TurnManager(deps);
    await manager.start(request);

    await vi.waitFor(() => {
      expect(phases(events)).toContain('failed');
    });

    const failed = events.at(-1);
    expect(failed?.error).toBe('boom');
    expect(messages[1]).toMatchObject({ error: 'boom' });
    expect((messages[1].metadata as { outcome: string }).outcome).toBe('failed');
  });

  it('cancels mid-stream and persists the partial content as cancelled', async () => {
    const tokens: string[] = [];
    let release: (() => void) | null = null;
    const { deps, events, messages } = makeDeps({
      gateway: {
        chatStream: async function* () {
          while (true) {
            if (tokens.length > 0) {
              yield tokens.shift() as string;
              continue;
            }
            await new Promise<void>((resolve) => {
              release = resolve;
            });
          }
        },
      },
    });

    const manager = new TurnManager(deps);
    tokens.push('partial');
    await manager.start(request);

    await vi.waitFor(() => {
      expect(phases(events)).toContain('streaming');
    });
    expect(manager.isActive()).toBe(true);

    expect(manager.cancel()).toBe(true);
    await vi.waitFor(() => {
      expect(phases(events)).toContain('cancelled');
    });

    expect(events.at(-1)).toMatchObject({ durationMs: expect.any(Number) });
    expect(messages[1]).toMatchObject({ content: 'partial' });
    expect((messages[1].metadata as { outcome: string }).outcome).toBe('cancelled');
    expect(manager.isActive()).toBe(false);
    expect(manager.cancel()).toBe(false);
  });

  it('skips persisting an empty completed turn', async () => {
    const { deps, messages } = makeDeps({
      gateway: { async *chatStream() {} },
    });

    const manager = new TurnManager(deps);
    await manager.start(request);

    await vi.waitFor(() => {
      expect(manager.isActive()).toBe(false);
    });
    expect(messages).toHaveLength(1);
  });

  it('generates a title for the first exchange when the titles task is assigned', async () => {
    const chat = vi.fn(async () => '  "A Chat About Testing"  ');
    const getConversationById = vi.fn(async () => ({ id: 'conv_existing', title: 'hello there' }));
    const updateConversation = vi.fn(async () => ({}));
    const { deps } = makeDeps({
      getConfig: () =>
        ({
          providers: [provider],
          taskAssignments: { chat: 'test-model', titles: 'test-model' },
        }) as unknown as ReturnType<TurnManagerDeps['getConfig']>,
      gateway: {
        async *chatStream() {
          yield 'Hello';
        },
        chat,
      },
      conversations: {
        async createConversation(title: string) {
          return { id: 'conv_created' };
        },
        async conversationExists(id: string) {
          return true;
        },
        getConversationById,
        updateConversation,
      },
    });

    const manager = new TurnManager(deps);
    await manager.start(request);

    await vi.waitFor(() => {
      expect(updateConversation).toHaveBeenCalledWith('conv_existing', { title: 'A Chat About Testing' });
    });
    expect(chat).toHaveBeenCalledWith(
      expect.objectContaining({ task: 'titles', modelId: 'test-model' })
    );
  });

  it('does not generate titles when the titles task is unassigned', async () => {
    const chat = vi.fn(async () => 'Title');
    const { deps } = makeDeps({
      gateway: {
        async *chatStream() {
          yield 'Hello';
        },
        chat,
      },
    });

    const manager = new TurnManager(deps);
    await manager.start(request);

    await vi.waitFor(() => {
      expect(manager.isActive()).toBe(false);
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(chat).not.toHaveBeenCalled();
  });
});
