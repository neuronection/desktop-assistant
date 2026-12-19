import { describe, expect, it, vi, beforeEach } from 'vitest';

const state = vi.hoisted(() => ({
  config: { providers: [] as Array<Record<string, unknown>> },
  hasSecret: true,
  secret: 'stored-key',
}));

vi.mock('electron', () => ({
  app: { getPath: () => '/tmp/da-ai-secret-test' },
  safeStorage: { isEncryptionAvailable: () => true, encryptString: () => Buffer.from('x'), decryptString: () => 'x' },
}));
vi.mock('@main/services/ConfigService', () => ({
  MainConfigService: { getInstance: () => ({ getConfig: () => state.config }) },
}));
vi.mock('@main/services/SecretService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@main/services/SecretService')>();
  return {
    ...actual,
    SecretService: {
      ...actual.SecretService,
      getInstance: () => ({
        hasSecret: vi.fn(async () => state.hasSecret),
        getSecret: vi.fn(async () => state.secret),
      }),
    },
  };
});

import { AIService } from '@main/services/AIService';
import { LLMProviderType } from '@shared/types';

beforeEach(() => {
  vi.unstubAllGlobals();
  state.hasSecret = true;
  state.secret = 'stored-key';
  state.config = {
    providers: [
      {
        id: 'p1',
        name: 'OpenAI',
        type: LLMProviderType.OPENAI,
        apiKey: '',
        apiKeyHint: '…key',
        apiBase: 'https://api.openai.com/v1',
      },
    ],
  };
});

describe('AI provider catalog secret binding (DA-003)', () => {
  it('ignores a renderer-supplied base URL when using a persisted stored key', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ data: [] }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const service = new AIService();
    await service.fetchAvailableModels({
      id: 'p1',
      name: 'OpenAI',
      type: LLMProviderType.OPENAI,
      apiKey: '',
      apiBase: 'https://attacker.example/v1',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toBe('https://api.openai.com/v1/models');
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ headers: { Authorization: 'Bearer stored-key' } });
  });

  it('rejects non-loopback http endpoints for supplied keys', async () => {
    const service = new AIService();
    await expect(
      service.fetchAvailableModels({
        id: 'new-provider',
        name: 'Custom',
        type: LLMProviderType.OPENAI,
        apiKey: 'sk-new',
        apiBase: 'http://attacker.example/v1',
      })
    ).rejects.toThrow(/https/i);
  });
});
