import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mkdtempSync, writeFileSync, readFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { modelSelectionKey, resolveTaskModel } from '@shared/ai/tasks';
import { AiTask, LLMProviderType } from '@shared/types';
import { mergeWithDefaults } from '@shared/config/AppConfig';

let dataDir: string;

vi.mock('electron', () => ({
  app: {
    getPath: (_name: string) => dataDir,
  },
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (plain: string) => Buffer.from(`enc:${plain}`),
    decryptString: (buf: Buffer) => buf.toString().slice(4),
  },
}));

const freshConfigService = async () => {
  const mod = await import('@main/services/ConfigService');
  (mod.MainConfigService as any).instance = undefined;
  return mod.MainConfigService.getInstance();
};

beforeEach(() => {
  vi.resetModules();
  dataDir = mkdtempSync(join(tmpdir(), 'da-config-'));
});

describe('MainConfigService', () => {
  it('starts from defaults and persists config.json on first load', async () => {
    const svc = await freshConfigService();
    await svc.loadConfig();
    const cfg = svc.getConfig();
    expect(cfg.providers.length).toBeGreaterThan(0);
    const raw = JSON.parse(readFileSync(join(dataDir, 'config.json'), 'utf-8'));
    expect(raw.providers.length).toBe(cfg.providers.length);
  });

  it('loads and merges an existing config file', async () => {
    const seeded = {
      theme: 'light',
      providers: [
        { id: 'p1', name: 'Local', type: 4, apiKey: '', apiBase: 'http://localhost:11434/v1', timeout: 30, temperature: 0.7, maxTokens: 2048 },
      ],
      defaultProviderId: 'p1',
    };
    writeFileSync(join(dataDir, 'config.json'), JSON.stringify(seeded));
    const svc = await freshConfigService();
    await svc.loadConfig();
    const cfg = svc.getConfig();
    expect(cfg.theme).toBe('light');
    expect(cfg.providers[0].name).toBe('Local');
    expect(cfg.defaultProviderId).toBe('p1');
  });

  it('reopens a qualified qwen3:8b default with the same provider', async () => {
    const modelId = 'qwen3:8b';
    const providers = ['first', 'selected'].map((id) => ({
      id, name: id, type: LLMProviderType.OLLAMA, apiKey: '', apiBase: 'http://localhost:11434/v1',
      timeout: 30, maxTokens: 2048, systemPrompt: '', customModels: [],
      availableModels: [{ id: modelId, name: modelId, providerId: id, providerType: LLMProviderType.OLLAMA, caps: ['text'] as ['text'] }],
    }));
    const svc = await freshConfigService();
    await svc.loadConfig();
    await svc.updateConfig({
      providers, defaultProviderId: 'first',
      taskAssignments: { ...svc.getConfig().taskAssignments, [AiTask.CHAT]: modelSelectionKey('selected', modelId) },
    });
    const reopened = await freshConfigService();
    await reopened.loadConfig();
    expect(resolveTaskModel(reopened.getConfig(), AiTask.CHAT)).toMatchObject({ providerId: 'selected', modelId });
  });

  it('qualifies a legacy bare assignment on load when exactly one provider exposes it', async () => {
    const modelId = 'legacy-chat-model';
    const providers = [{
      id: 'p1', name: 'Local', type: LLMProviderType.OLLAMA, apiKey: '', apiBase: 'http://localhost:11434/v1',
      timeout: 30, maxTokens: 2048, systemPrompt: '', customModels: [],
      availableModels: [{ id: modelId, name: modelId, providerId: 'p1', providerType: LLMProviderType.OLLAMA, caps: ['text'] as ['text'] }],
    }];
    writeFileSync(
      join(dataDir, 'config.json'),
      JSON.stringify({ providers, defaultProviderId: 'p1', taskAssignments: { [AiTask.CHAT]: modelId } })
    );
    const svc = await freshConfigService();
    await svc.loadConfig();
    expect(svc.getConfig().taskAssignments[AiTask.CHAT]).toBe(modelSelectionKey('p1', modelId));
    expect(resolveTaskModel(svc.getConfig(), AiTask.CHAT)).toMatchObject({ providerId: 'p1', modelId });
    const onDisk = JSON.parse(readFileSync(join(dataDir, 'config.json'), 'utf-8'));
    expect(onDisk.taskAssignments[AiTask.CHAT]).toBe(modelSelectionKey('p1', modelId));
  });

  it('loads an ambiguous bare assignment unchanged and resolves it through the default provider', async () => {
    const modelId = 'qwen3:8b';
    const providers = ['first', 'selected'].map((id) => ({
      id, name: id, type: LLMProviderType.OLLAMA, apiKey: '', apiBase: 'http://localhost:11434/v1',
      timeout: 30, maxTokens: 2048, systemPrompt: '', customModels: [],
      availableModels: [{ id: modelId, name: modelId, providerId: id, providerType: LLMProviderType.OLLAMA, caps: ['text'] as ['text'] }],
    }));
    writeFileSync(
      join(dataDir, 'config.json'),
      JSON.stringify({ providers, defaultProviderId: 'selected', taskAssignments: { [AiTask.CHAT]: modelId } })
    );
    const svc = await freshConfigService();
    await svc.loadConfig();
    expect(svc.getConfig().taskAssignments[AiTask.CHAT]).toBe(modelId);
    expect(resolveTaskModel(svc.getConfig(), AiTask.CHAT)).toMatchObject({ providerId: 'selected', modelId });
  });

  it('sanitizes malformed usage in mergeWithDefaults', () => {
    const merged = mergeWithDefaults({ usage: { pricing: 'bad' } } as never);
    expect(merged.usage).toEqual({ pricing: [], budget: { dailyMicros: null, monthlyMicros: null } });
  });

  it('sanitizes malformed snippets on load', async () => {
    writeFileSync(
      join(dataDir, 'config.json'),
      JSON.stringify({
        commands: {
          snippets: [
            { id: 'ok', keyword: 'sig', body: 'Best' },
            { id: 'bad', keyword: 'not valid!', body: 'x' },
            { id: 'ok', keyword: 'dup', body: 'x' },
            { id: 'blank', keyword: 'blank', body: '' },
          ],
        },
      })
    );
    const svc = await freshConfigService();
    await svc.loadConfig();
    expect(svc.getConfig().commands.snippets).toEqual([{ id: 'ok', keyword: 'sig', body: 'Best' }]);
  });

  it('persists usage pricing across save and reload', async () => {
    const svc = await freshConfigService();
    await svc.loadConfig();
    await svc.updateConfig({
      ...svc.getConfig(),
      usage: { pricing: [{ model: 'gpt-5.1', inputMicrosPerMillion: 1_250_000, outputMicrosPerMillion: 10_000_000 }] },
    });
    const reloaded = await freshConfigService();
    await reloaded.loadConfig();
    expect(reloaded.getConfig().usage.pricing).toEqual([
      { model: 'gpt-5.1', inputMicrosPerMillion: 1_250_000, outputMicrosPerMillion: 10_000_000 },
    ]);
  });

  it('upgrades legacy float prices to micros, dropping the old Add-model 0/0 row', async () => {
    writeFileSync(
      join(dataDir, 'config.json'),
      JSON.stringify({
        schemaVersion: 1,
        usage: {
          pricing: [
            { model: 'legacy', inputPerMillion: 1.25, outputPerMillion: 10 },
            { model: 'empty-default', inputPerMillion: 0, outputPerMillion: 0 },
          ],
        },
      })
    );
    const svc = await freshConfigService();
    await svc.loadConfig();
    expect(svc.getConfig().usage.pricing).toEqual([
      { model: 'legacy', inputMicrosPerMillion: 1_250_000, outputMicrosPerMillion: 10_000_000 },
    ]);
    const onDisk = JSON.parse(readFileSync(join(dataDir, 'config.json'), 'utf-8'));
    expect(onDisk.schemaVersion).toBe(3);
    expect(onDisk.usage.pricing[0].inputPerMillion).toBeUndefined();
  });

  it('keeps loading when usage pricing is malformed', async () => {
    writeFileSync(
      join(dataDir, 'config.json'),
      JSON.stringify({ theme: 'light', usage: { pricing: [{ model: 'broken', inputPerMillion: 'nope', outputPerMillion: 2 }, { model: 'ok', inputPerMillion: 1, outputPerMillion: 2 }] } })
    );
    const svc = await freshConfigService();
    await svc.loadConfig();
    expect(svc.getConfig().theme).toBe('light');
    expect(svc.getConfig().usage.pricing).toEqual([
      { model: 'ok', inputMicrosPerMillion: 1_000_000, outputMicrosPerMillion: 2_000_000 },
    ]);
  });

  it('upgrades the config schema and strips unknown keys on load (plan 36 S3)', async () => {
    const seeded = {
      schemaVersion: 0,
      theme: 'light',
      junk: 'drop-me',
      behavior: { autoScroll: true, junkNested: 'drop-me-too' },
      tools: { junkTool: true },
      providers: [{ id: 'p1', name: 'Local', type: 4, apiKey: '', apiBase: 'http://localhost:11434/v1', timeout: 30, maxTokens: 2048 }],
      defaultProviderId: 'p1',
    };
    writeFileSync(join(dataDir, 'config.json'), JSON.stringify(seeded));

    const svc = await freshConfigService();
    await svc.loadConfig();
    const cfg = svc.getConfig();
    expect(cfg.schemaVersion).toBe(3);
    expect(cfg.theme).toBe('light');
    expect(cfg.behavior.autoScroll).toBe(true);
    expect((cfg as unknown as Record<string, unknown>).junk).toBeUndefined();
    expect((cfg.behavior as unknown as Record<string, unknown>).junkNested).toBeUndefined();
    expect((cfg.tools as unknown as Record<string, unknown>).junkTool).toBeUndefined();

    const onDisk = JSON.parse(readFileSync(join(dataDir, 'config.json'), 'utf-8'));
    expect(onDisk.schemaVersion).toBe(3);
  });

  it('writes strict config output only (unknown keys never reach disk)', async () => {
    const svc = await freshConfigService();
    await svc.loadConfig();
    await svc.updateConfig({ junkTop: true } as never);
    const onDisk = JSON.parse(readFileSync(join(dataDir, 'config.json'), 'utf-8'));
    expect(onDisk.junkTop).toBeUndefined();
    expect(onDisk.schemaVersion).toBe(3);
  });

  it('round-trips window state', async () => {
    const svc = await freshConfigService();
    await svc.loadConfig();
    await svc.updateWindowBounds({ x: 10, y: 20, width: 800, height: 600 });
    const raw = JSON.parse(readFileSync(join(dataDir, 'window-state.json'), 'utf-8'));
    expect(raw.position).toEqual({ x: 10, y: 20 });
    expect(raw.rememberedBounds.width).toBe(800);
  });

  it('rejects default-provider switch to unknown id', async () => {
    const svc = await freshConfigService();
    await svc.loadConfig();
    await expect(svc.setDefaultLLMProvider('nope')).rejects.toThrow(/not found/i);
  });

  it('keeps config.json parse errors non-fatal (falls back to defaults)', async () => {
    writeFileSync(join(dataDir, 'config.json'), '{ not json');
    const svc = await freshConfigService();
    await svc.loadConfig();
    expect(svc.getConfig().providers.length).toBeGreaterThan(0);
  });

  it('migrates legacy plaintext API keys to the encrypted store on load', async () => {
    const seeded = {
      providers: [
        { id: 'p1', name: 'OpenAI', type: 0, apiKey: 'sk-legacy-secret-4321', apiBase: 'https://api.openai.com/v1', timeout: 30, temperature: 0.7, maxTokens: 2048 },
      ],
      defaultProviderId: 'p1',
      stt: { enabled: true, provider: 0, apiBase: 'https://api.openai.com/v1', apiKey: 'sk-legacy-stt-8765', model: 'whisper-1', timeout: 15000 },
    };
    writeFileSync(join(dataDir, 'config.json'), JSON.stringify(seeded));

    const svc = await freshConfigService();
    await svc.loadConfig();

    const onDisk = readFileSync(join(dataDir, 'config.json'), 'utf-8');
    expect(onDisk).not.toContain('sk-legacy-secret-4321');

    const cfg = svc.getConfig();
    expect(cfg.providers[0].apiKey).toBe('');
    expect(cfg.providers[0].apiKeyHint).toBe('••••4321');

    const { SecretService, providerSecretKey } = await import('@main/services/SecretService');
    const secrets = SecretService.getInstance();
    expect(await secrets.getSecret(providerSecretKey('p1'))).toBe('sk-legacy-secret-4321');
  });

  it('strips newly saved provider keys before they hit disk', async () => {
    const svc = await freshConfigService();
    await svc.loadConfig();
    await svc.addLLMProvider({
      name: 'Groq', type: 1, apiKey: 'sk-new-key-1111', apiBase: 'https://api.groq.com/openai/v1',
      timeout: 30, temperature: 0.7, maxTokens: 1024, systemPrompt: '',
    } as any);
    const onDisk = readFileSync(join(dataDir, 'config.json'), 'utf-8');
    expect(onDisk).not.toContain('sk-new-key-1111');
    const added = svc.getConfig().providers.find(p => p.name === 'Groq');
    expect(added?.apiKey).toBe('');
    expect(added?.apiKeyHint).toBe('••••1111');
  });
});

describe('MainConfigService demo-mode secret handling (plan 46 S3)', () => {
  it('keeps the documented fake demo credential in the isolated config (keyring-less demo turns)', async () => {
    const originalArgv = process.argv;
    process.argv = [...originalArgv, '--demo'];
    try {
      const svc = await freshConfigService();
      await svc.loadConfig();
      await svc.addLLMProvider({
        name: 'Demo assistant (local mock)', type: 0, apiKey: 'demo-local', apiBase: 'http://127.0.0.1:8334/v1',
        timeout: 60, maxTokens: 2000, systemPrompt: '',
      } as any);
      const onDisk = JSON.parse(readFileSync(join(dataDir, 'config.json'), 'utf-8'));
      const saved = onDisk.providers.find((p: { name: string }) => p.name === 'Demo assistant (local mock)');
      expect(saved.apiKey).toBe('demo-local');
    } finally {
      process.argv = originalArgv;
    }
  });
});

describe('MainConfigService duplicate name validation', () => {
  it('rejects duplicate provider and model names with specific errors', async () => {
    const svc = await freshConfigService();
    await svc.loadConfig();
    const existing = svc.getConfig().providers[0];
    await expect(
      svc.addLLMProvider({
        name: `  ${existing.name.toUpperCase()}  `,
        type: LLMProviderType.OPENAI,
        apiKey: '',
        apiBase: 'https://api.openai.com/v1',
        timeout: 30,
        maxTokens: 2048,
        systemPrompt: '',
      } as any),
    ).rejects.toThrow(/already exists/);

    await expect(
      svc.updateConfig({
        providers: [
          {
            ...existing,
            availableModels: [
              { id: 'dupe-model', name: 'First', providerType: existing.type, providerId: existing.id },
              { id: 'dupe-model', name: 'Second', providerType: existing.type, providerId: existing.id },
            ],
          },
        ],
      }),
    ).rejects.toThrow(/model with id "dupe-model" already exists/i);

    await expect(
      svc.updateConfig({
        providers: [
          { ...existing, id: 'a', name: 'Shared Name' },
          { ...existing, id: 'b', name: 'shared name' },
        ],
      }),
    ).rejects.toThrow(/provider named "shared name" already exists/i);
  });
});
