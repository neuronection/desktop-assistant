import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mkdtempSync, writeFileSync, readFileSync, readdirSync, existsSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

let dataDir: string;

vi.mock('electron', () => ({
  app: {
    getPath: (_name: string) => dataDir,
    isPackaged: false,
  },
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (plain: string) => Buffer.from(`enc:${plain}`),
    decryptString: (buf: Buffer) => buf.toString().slice(4),
  },
}));

const freshConfig = async () => {
  const mod = await import('@main/services/ConfigService');
  (mod.MainConfigService as unknown as { instance?: unknown }).instance = undefined;
  return mod.MainConfigService.getInstance();
};

const freshSecrets = async () => {
  const mod = await import('@main/services/SecretService');
  (mod.SecretService as unknown as { instance?: unknown }).instance = undefined;
  return mod.SecretService.getInstance();
};

beforeEach(() => {
  vi.resetModules();
  dataDir = mkdtempSync(join(tmpdir(), 'da-durability-'));
});

describe('atomic JSON stores and quarantine (DA-010)', () => {
  it('quarantines a corrupt config, resets safely and reports the warning', async () => {
    const corrupt = '{"theme":"dark",';
    writeFileSync(join(dataDir, 'config.json'), corrupt);
    const service = await freshConfig();
    await service.loadConfig();
    expect(service.getConfig().theme).toBeTypeOf('string');
    expect(service.getLoadWarning()).toContain('corrupt');
    const backups = readdirSync(dataDir).filter((name) => name.startsWith('config.json.corrupt-'));
    expect(backups).toHaveLength(1);
    expect(readFileSync(join(dataDir, backups[0]), 'utf8')).toBe(corrupt);
    expect(() => JSON.parse(readFileSync(join(dataDir, 'config.json'), 'utf8'))).not.toThrow();
  });

  it('quarantines corrupt window state and rewrites a valid file', async () => {
    writeFileSync(join(dataDir, 'window-state.json'), 'not-json');
    const service = await freshConfig();
    await service.loadConfig();
    expect(service.getLoadWarning()).toContain('Window state');
    expect(readdirSync(dataDir).some((name) => name.startsWith('window-state.json.corrupt-'))).toBe(true);
    expect(JSON.parse(readFileSync(join(dataDir, 'window-state.json'), 'utf8'))).toMatchObject({ position: null });
  });

  it('serializes concurrent config writes atomically without temp leftovers', async () => {
    const service = await freshConfig();
    await service.loadConfig();
    await Promise.all(
      Array.from({ length: 8 }, (_, index) => service.updateConfig({ theme: (index % 2 === 0 ? 'dark' : 'light') as never }))
    );
    const parsed = JSON.parse(readFileSync(join(dataDir, 'config.json'), 'utf8'));
    expect(['dark', 'light']).toContain(parsed.theme);
    expect(readdirSync(dataDir).filter((name) => name.endsWith('.tmp'))).toEqual([]);
  });

  it('fails closed on a corrupt secrets store instead of overwriting it', async () => {
    const corrupt = '{"provider:p1": "not valid json"';
    writeFileSync(join(dataDir, 'secrets.json'), corrupt);
    const secrets = await freshSecrets();
    await expect(secrets.getSecret('provider:p1')).rejects.toThrow(/unreadable/i);
    await expect(secrets.setSecret('provider:p2', 'sk-x')).rejects.toThrow(/unreadable/i);
    const backups = readdirSync(dataDir).filter((name) => name.startsWith('secrets.json.corrupt-'));
    expect(backups).toHaveLength(1);
    expect(readFileSync(join(dataDir, backups[0]), 'utf8')).toBe(corrupt);
    expect(existsSync(join(dataDir, 'secrets.json'))).toBe(false);
  });
});
