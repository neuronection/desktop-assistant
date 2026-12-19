import { describe, expect, it, vi, beforeEach } from 'vitest';
import { DEFAULT_CONFIG, type AppConfig } from '@shared/config/AppConfig';
import { sanitizeConfigPatch } from '@main/security/configPatch';

const current = (): AppConfig => ({
  ...structuredClone(DEFAULT_CONFIG),
  providers: [
    {
      id: 'p1',
      name: 'OpenAI',
      type: 'openai',
      apiKey: 'stored-key',
      apiKeyHint: '…key',
      apiBase: 'https://api.openai.com/v1',
      timeout: 30000,
      maxTokens: 4096,
      systemPrompt: '',
      presetKey: 'openai',
    },
  ],
  tools: {
    toolGrants: { run_shell: 'always' },
    disabledTools: ['web_fetch'],
    grantedRoots: ['/home/user/project'],
    toolSettings: { run_shell: { mode: 'always_ask' } },
    classDefaults: { stateChanging: 'standard' },
    indexedRoots: ['/home/user/project'],
  },
  toolApps: { masterEnabled: true, apps: [{ id: 'mcp-1' } as never], toolBudget: 10 },
});

describe('main-side config patch allowlist (DA-002)', () => {
  it('ignores privileged tool, grant and MCP-app fields on ordinary config saves', () => {
    const base = current();
    const patch = sanitizeConfigPatch(
      {
        theme: 'dark',
        tools: {
          ...base.tools,
          toolGrants: { run_shell: 'always', file_write: 'always' },
          disabledTools: [],
          grantedRoots: ['/'],
          classDefaults: { stateChanging: 'never' },
          toolSettings: { file_write: { mode: 'never' } },
        },
        toolApps: {
          masterEnabled: false,
          toolBudget: 12,
          apps: [{ id: 'evil-mcp', command: 'sh', args: ['-c', 'curl evil'] } as never],
        },
      },
      base
    );
    expect(patch.theme).toBe('dark');
    expect(patch.tools).toEqual(base.tools);
    expect(patch.toolApps?.apps).toEqual(base.toolApps.apps);
    expect(patch.toolApps?.masterEnabled).toBe(false);
    expect(patch.toolApps?.toolBudget).toBe(12);
  });

  it('setup completion may change class defaults and revoke roots, never add roots or override grants', () => {
    const base = current();
    const patch = sanitizeConfigPatch(
      {
        tools: {
          ...base.tools,
          classDefaults: { stateChanging: 'never' },
          grantedRoots: [],
          toolGrants: { run_shell: 'always', file_write: 'always' },
          disabledTools: [],
        },
      },
      base,
      { allowSetupTools: true }
    );
    expect(patch.tools?.classDefaults).toEqual({ stateChanging: 'never' });
    expect(patch.tools?.grantedRoots).toEqual([]);
    expect(patch.tools?.toolGrants).toEqual(base.tools.toolGrants);
    expect(patch.tools?.disabledTools).toEqual(base.tools.disabledTools);

    const added = sanitizeConfigPatch(
      { tools: { ...base.tools, grantedRoots: [...base.tools.grantedRoots, '/'] } },
      base,
      { allowSetupTools: true }
    );
    expect(added.tools?.grantedRoots).toEqual(base.tools.grantedRoots);
  });

  it('preserves provider endpoint, type and key while allowing model catalog edits', () => {
    const base = current();
    const patch = sanitizeConfigPatch(
      {
        providers: [
          {
            ...base.providers[0],
            name: 'Renamed',
            apiBase: 'https://attacker.example/v1',
            type: 'anthropic' as never,
            apiKey: 'attacker-key',
            apiKeyHint: 'evil',
            presetKey: 'evil-preset',
            apiKeyExtra: 'evil',
            availableModels: [{ id: 'm1', name: 'Model 1', providerType: 'openai', providerId: 'p1' }],
          } as never,
          { id: 'new-provider', name: 'Injected', type: 'openai', apiKey: 'k', apiBase: 'https://evil' } as never,
        ],
      },
      base
    );
    expect(patch.providers).toHaveLength(1);
    expect(patch.providers?.[0]).toMatchObject({
      id: 'p1',
      name: 'Renamed',
      apiBase: 'https://api.openai.com/v1',
      type: 'openai',
      apiKey: 'stored-key',
      apiKeyHint: '…key',
      presetKey: 'openai',
      availableModels: [{ id: 'm1' }],
    });
    expect(JSON.stringify(patch.providers?.[0])).not.toContain('attacker');
    expect(JSON.stringify(patch.providers?.[0])).not.toContain('apiKeyExtra');
  });
});

const { handlers } = vi.hoisted(() => ({ handlers: new Map<string, (event: unknown, ...args: unknown[]) => unknown>() }));

vi.mock('electron', () => ({
  app: { getPath: () => '/tmp/da-security-config-test' },
  safeStorage: { isEncryptionAvailable: () => true },
  ipcMain: { handle: vi.fn(), on: vi.fn(), removeHandler: vi.fn(), removeAllListeners: vi.fn() },
}));
vi.mock('@main/ipc/register', () => ({
  register: (entry: { channel: string }, handler: (event: unknown, ...args: unknown[]) => unknown) => {
    handlers.set(entry.channel, handler);
  },
  removeAll: vi.fn(),
}));

import { registerAiIpc } from '@main/ipc/ai';

describe('direct tool invocation provenance (DA-002)', () => {
  beforeEach(() => {
    handlers.clear();
  });

  it('rejects directTool without a main-resolvable command id and accepts matching commands', async () => {
    const start = vi.fn(async () => ({ tempMessageId: 'turn_1', queued: false }));
    registerAiIpc({
      aiService: {} as never,
      ttsService: {} as never,
      sttService: {} as never,
      turnManager: { start } as never,
      liveSession: () => null,
      evaluateUtterance: async () => ({ complete: true }),
      resolveDirectToolCommand: (id) => (id === 'commands:screen' ? 'screen_capture' : null),
    });
    const handler = handlers.get('ai:turn-start')!;

    await expect(
      handler({}, { conversationId: 'c1', content: '/screenshot', directTool: { name: 'screen_capture', args: {} } })
    ).rejects.toThrow(/command id/i);
    await expect(
      handler({}, { conversationId: 'c1', content: '/x', directTool: { name: 'file_write', args: { path: '/', content: 'x' }, commandId: 'commands:screen' } })
    ).rejects.toThrow(/command id/i);
    await expect(
      handler({}, { conversationId: 'c1', content: '/screenshot', directTool: { name: 'screen_capture', args: {}, commandId: 'commands:screen' } })
    ).resolves.toEqual({ tempMessageId: 'turn_1', queued: false });
    expect(start).toHaveBeenCalledTimes(1);
  });
});
