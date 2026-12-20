import { describe, it, expect } from 'vitest';
import { AiTask, ASSIGNABLE_AI_TASKS, AUDIT_ONLY_AI_TASKS, LLMProviderType, TASK_SCOPE_POLICIES } from '@shared/types';
import { AppConfig, DEFAULT_CONFIG, mergeWithDefaults } from '@shared/config/AppConfig';
import { hasCap, inferModelCaps, modelSelectionKey, modelTuning, resolveTaskModel } from '@shared/ai/tasks';

const provider = (overrides: Partial<AppConfig['providers'][number]> = {}): AppConfig['providers'][number] => ({
  id: 'p1',
  name: 'Provider One',
  type: LLMProviderType.OPENAI,
  apiKey: '',
  apiBase: 'http://localhost:11434/v1',
  timeout: 1000,
  temperature: 0.5,
  maxTokens: 1000,
  systemPrompt: '',
  availableModels: [],
  customModels: [],
  ...overrides,
});

const config = (overrides: Partial<AppConfig> = {}): AppConfig => ({
  ...DEFAULT_CONFIG,
  providers: [provider()],
  ...overrides,
});

describe('resolveTaskModel', () => {
  it('prefers the explicit model over the task assignment', () => {
    const cfg = config({
      taskAssignments: { [AiTask.CHAT]: 'm-chat', [AiTask.TITLES]: null },
      providers: [provider({ availableModels: [{ id: 'm-explicit', name: 'Explicit', providerType: LLMProviderType.OPENAI, providerId: 'p1' }, { id: 'm-chat', name: 'Chat', providerType: LLMProviderType.OPENAI, providerId: 'p1' }] })],
    });
    const resolution = resolveTaskModel(cfg, AiTask.CHAT, 'm-explicit');
    expect(resolution?.modelId).toBe('m-explicit');
    expect(resolution?.provider.id).toBe('p1');
  });

  it('falls back to the task assignment, then the legacy default chat model', () => {
    const cfg = config({
      defaultChatModelId: 'm-legacy',
      providers: [provider({ availableModels: [{ id: 'm-legacy', name: 'Legacy', providerType: LLMProviderType.OPENAI, providerId: 'p1' }] })],
    });
    expect(resolveTaskModel(cfg, AiTask.CHAT, null)?.modelId).toBe('m-legacy');

    const withAssignment = config({
      taskAssignments: { [AiTask.CHAT]: 'm-current', [AiTask.TITLES]: null },
      defaultChatModelId: 'm-legacy',
      providers: [provider({ availableModels: [{ id: 'm-current', name: 'Current', providerType: LLMProviderType.OPENAI, providerId: 'p1' }, { id: 'm-legacy', name: 'Legacy', providerType: LLMProviderType.OPENAI, providerId: 'p1' }] })],
    });
    expect(resolveTaskModel(withAssignment, AiTask.CHAT, null)?.modelId).toBe('m-current');
  });

  it('returns null when nothing resolves and skips unknown model ids', () => {
    expect(resolveTaskModel(config(), AiTask.CHAT, 'ghost')).toBeNull();
    expect(resolveTaskModel(config(), AiTask.TITLES, null)).toBeNull();
    const dangling = config({ taskAssignments: { [AiTask.CHAT]: 'ghost', [AiTask.TITLES]: null } });
    expect(resolveTaskModel(dangling, AiTask.CHAT, null)).toBeNull();
  });
});

describe('hasCap', () => {
  it('treats cap-less legacy models as unrestricted and honours explicit caps', () => {
    const legacy = { id: 'm1', name: 'm1', providerType: LLMProviderType.OPENAI, providerId: 'p1' };
    expect(hasCap(legacy, 'tools')).toBe(true);
    const restricted = { ...legacy, caps: ['text' as const] };
    expect(hasCap(restricted, 'tools')).toBe(false);
    expect(hasCap(restricted, 'text')).toBe(true);
  });
});

describe('inferModelCaps', () => {
  it('infers embeddings, stt, tts and vision from the model id', () => {
    expect(inferModelCaps('text-embedding-3-large')).toEqual(['embeddings']);
    expect(inferModelCaps('whisper-1')).toEqual(['stt']);
    expect(inferModelCaps('tts-1-hd')).toEqual(['tts']);
    expect(inferModelCaps('gpt-4o-mini')).toEqual(['text', 'tools', 'vision']);
    expect(inferModelCaps('llama3:8b')).toEqual(['text', 'tools']);
  });
});

describe('modelTuning', () => {
  it('lets the model override provider tuning', () => {
    const p = provider();
    const model = { id: 'm1', name: 'm1', providerType: LLMProviderType.OPENAI, providerId: 'p1', temperature: 0.2, maxTokens: 512 };
    expect(modelTuning(p, model)).toEqual({ temperature: 0.2, maxTokens: 512 });
  });

  it('suppresses temperature for reasoning models unless explicitly set', () => {
    const p = provider();
    const reasoning = { id: 'o4', name: 'o4', providerType: LLMProviderType.OPENAI, providerId: 'p1', reasoningEffort: 'high' };
    expect(modelTuning(p, reasoning)).toEqual({ reasoningEffort: 'high', maxTokens: 1000 });
    const explicit = { ...reasoning, temperature: 0.1 };
    expect(modelTuning(p, explicit)).toEqual({ reasoningEffort: 'high', temperature: 0.1, maxTokens: 1000 });
  });

  it('passes reasoning_effort none through while keeping temperature', () => {
    const p = provider();
    const noReasoning = { id: 'm-luna', name: 'luna', providerType: LLMProviderType.OPENAI, providerId: 'p1', reasoningEffort: 'none' };
    expect(modelTuning(p, noReasoning)).toEqual({ reasoningEffort: 'none', temperature: 0.5, maxTokens: 1000 });
  });

  it('omits temperature entirely when neither model nor provider carries one (ADR-0038 addendum)', () => {
    const p = provider({ temperature: undefined });
    const unset = { id: 'm1', name: 'm1', providerType: LLMProviderType.OPENAI, providerId: 'p1' };
    const tuning = modelTuning(p, unset);
    expect('temperature' in tuning).toBe(false);
    // An explicitly-configured value still rides the wire:
    expect(modelTuning(p, { ...unset, temperature: 0.3 }).temperature).toBe(0.3);
    expect(modelTuning(provider(), unset).temperature).toBe(0.5);
  });
});

describe('persona_localize task assignment (plan 250)', () => {
  it('exists as an assignable task slot defaulting to unassigned and never falls back to chat', () => {
    expect(AiTask.PERSONA_LOCALIZE).toBe('persona_localize');
    expect(DEFAULT_CONFIG.taskAssignments[AiTask.PERSONA_LOCALIZE]).toBeNull();
    const cfg = config({
      taskAssignments: { ...DEFAULT_CONFIG.taskAssignments, [AiTask.CHAT]: 'm-chat' },
      providers: [
        provider({
          availableModels: [
            {
              id: 'm-chat',
              name: 'Chat',
              providerType: LLMProviderType.OPENAI,
              providerId: 'p1',
            },
          ],
        }),
      ],
    });
    expect(resolveTaskModel(cfg, AiTask.PERSONA_LOCALIZE, null)).toBeNull();

    const assigned = config({
      taskAssignments: {
        ...DEFAULT_CONFIG.taskAssignments,
        [AiTask.PERSONA_LOCALIZE]: 'm-chat',
      },
      providers: cfg.providers,
    });
    expect(resolveTaskModel(assigned, AiTask.PERSONA_LOCALIZE, null)?.modelId).toBe('m-chat');
  });

  it('sanitizes and keeps the persona_localize assignment', () => {
    const merged = mergeWithDefaults({
      taskAssignments: { [AiTask.PERSONA_LOCALIZE]: 'm-localize' },
    });
    expect(merged.taskAssignments[AiTask.PERSONA_LOCALIZE]).toBe('m-localize');
  });
});

describe('class-L single local task surface (plan 260 T5)', () => {
  it('declares local_owner policy for every assignable task and keeps intent audit-only', () => {
    expect(AUDIT_ONLY_AI_TASKS).toEqual([AiTask.INTENT]);
    expect(Object.keys(TASK_SCOPE_POLICIES).sort()).toEqual([...ASSIGNABLE_AI_TASKS].sort());
    expect(Object.values(TASK_SCOPE_POLICIES).every((policy) => policy === 'local_owner')).toBe(true);
    expect(Object.keys(TASK_SCOPE_POLICIES)).not.toContain(AiTask.INTENT);
    expect(ASSIGNABLE_AI_TASKS).toEqual(expect.arrayContaining([AiTask.EMBED, AiTask.PLUMBING]));
  });

  it('defaults every assignable task to one local assignment map with no intent slot', () => {
    const keys = Object.keys(DEFAULT_CONFIG.taskAssignments).sort();
    expect(keys).toEqual([...ASSIGNABLE_AI_TASKS].sort());
    expect(keys).not.toContain(AiTask.INTENT);
  });

  it('sanitizes stray intent and keeps embed/plumbing assignable on the local surface', () => {
    const merged = mergeWithDefaults({
      providers: [
        provider({
          availableModels: [
            { id: 'm-embed', name: 'Embed', providerType: LLMProviderType.OPENAI, providerId: 'p1' },
            { id: 'm-plumb', name: 'Plumbing', providerType: LLMProviderType.OPENAI, providerId: 'p1' },
          ],
        }),
      ],
      taskAssignments: {
        ...DEFAULT_CONFIG.taskAssignments,
        [AiTask.EMBED]: 'm-embed',
        [AiTask.PLUMBING]: 'm-plumb',
        [AiTask.INTENT]: 'm-ghost',
      } as unknown as AppConfig['taskAssignments'],
    });
    expect(merged.taskAssignments[AiTask.EMBED]).toBe(modelSelectionKey('p1', 'm-embed'));
    expect(merged.taskAssignments[AiTask.PLUMBING]).toBe(modelSelectionKey('p1', 'm-plumb'));
    expect((merged.taskAssignments as Record<string, string | null>)[AiTask.INTENT]).toBeUndefined();
  });

  it('resolves every assignable task from the same local config surface', () => {
    const localModel = { id: 'm-local', name: 'Local', providerType: LLMProviderType.OPENAI, providerId: 'p1' };
    const assignments = Object.fromEntries(
      ASSIGNABLE_AI_TASKS.map((task) => [task, 'm-local'])
    ) as unknown as AppConfig['taskAssignments'];
    const cfg = config({
      providers: [provider({ availableModels: [localModel] })],
      taskAssignments: assignments,
    });
    for (const task of ASSIGNABLE_AI_TASKS) {
      expect(resolveTaskModel(cfg, task, null)?.modelId).toBe('m-local');
    }
    expect(resolveTaskModel(cfg, AiTask.INTENT, null)).toBeNull();
  });
});

describe('mergeWithDefaults ai-settings migration', () => {
  it('seeds the chat task from the legacy default chat model', () => {
    const merged = mergeWithDefaults({ defaultChatModelId: 'm-legacy' });
    expect(merged.taskAssignments[AiTask.CHAT]).toBe('m-legacy');
    expect(merged.taskAssignments[AiTask.TITLES]).toBeNull();
  });

  it('keeps explicit assignments over the legacy fallback', () => {
    const merged = mergeWithDefaults({
      defaultChatModelId: 'm-legacy',
      taskAssignments: { [AiTask.CHAT]: 'm-current', [AiTask.TITLES]: 'm-legacy' },
    });
    expect(merged.taskAssignments[AiTask.CHAT]).toBe('m-current');
    expect(merged.taskAssignments[AiTask.TITLES]).toBe('m-legacy');
  });
});
