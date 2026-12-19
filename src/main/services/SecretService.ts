import { safeStorage } from 'electron';
import { join } from 'path';
import { isSecureStorageAvailable } from '@main/security/storageBackend';
import { getAppDataPath } from '@main/utils/config';
import { readJsonFile, writeJsonAtomic } from '@main/utils/jsonStore';
import { logLine } from '@main/log';

export interface SecretBackend {
  isEncryptionAvailable(): boolean;
  encryptString(plainText: string): Buffer;
  decryptString(encrypted: Buffer): string;
}

export const providerSecretKey = (providerId: string): string => `provider:${providerId}`;

export class SecretService {
  private static instance: SecretService;
  private backend: SecretBackend | null = null;
  private store: Record<string, string> | null = null;
  private loadPromise: Promise<Record<string, string>> | null = null;
  private loadError: string | null = null;
  private readonly storePath: string;

  private constructor() {
    // Honors DESKTOP_ASSISTANT_DATA_DIR like every other data location —
    // dev/test profiles must never read or write the real keyring store
    // (family security isolation; found by the plan 26 smoke pass).
    this.storePath = join(getAppDataPath(), 'secrets.json');
  }

  static getInstance(): SecretService {
    if (!SecretService.instance) {
      SecretService.instance = new SecretService();
    }
    return SecretService.instance;
  }

  setBackend(backend: SecretBackend): void {
    this.backend = backend;
    this.store = null;
    this.loadPromise = null;
    this.loadError = null;
  }

  private getBackend(): SecretBackend {
    return this.backend ?? safeStorage;
  }

  private backendAvailable(): boolean {
    if (this.backend) {
      return this.backend.isEncryptionAvailable();
    }
    return isSecureStorageAvailable();
  }

  private async loadStore(): Promise<Record<string, string>> {
    if (this.store) {
      return this.store;
    }
    if (!this.loadPromise) {
      this.loadPromise = (async () => {
        const result = await readJsonFile<Record<string, string>>(this.storePath, {
          quarantine: true,
          isValid: (value) =>
            Boolean(value) &&
            typeof value === 'object' &&
            !Array.isArray(value) &&
            Object.values(value as Record<string, unknown>).every((entry) => typeof entry === 'string'),
        });
        if (result.status === 'ok') {
          this.store = result.value;
          return result.value;
        }
        if (result.status === 'missing') {
          this.store = {};
          return this.store;
        }
        const detail =
          result.status === 'corrupt'
            ? `corrupt store quarantined at ${result.backupPath ?? '(quarantine failed)'}: ${result.error}`
            : `read error: ${result.error}`;
        this.loadError = `Secret store is unreadable (${detail}). Refusing to overwrite it.`;
        logLine('error', this.loadError);
        throw new Error(this.loadError);
      })();
    }
    return this.loadPromise;
  }

  private async persistStore(): Promise<void> {
    await writeJsonAtomic(this.storePath, this.store ?? {}, { mode: 0o600 });
  }

  async setSecret(key: string, value: string): Promise<void> {
    if (!value) {
      return;
    }
    const backend = this.getBackend();
    if (!this.backendAvailable()) {
      throw new Error('OS-protected secret storage is not available on this system (keyring/backend missing). The key was NOT saved.');
    }
    const store = await this.loadStore();
    store[key] = backend.encryptString(value).toString('base64');
    await this.persistStore();
  }

  async getSecret(key: string): Promise<string | null> {
    const raw = (await this.loadStore())[key];
    if (!raw) {
      return null;
    }
    try {
      return this.getBackend().decryptString(Buffer.from(raw, 'base64'));
    } catch (error) {
      console.error(`Failed to decrypt secret '${key}':`, error);
      return null;
    }
  }

  async deleteSecret(key: string): Promise<void> {
    const store = await this.loadStore();
    if (key in store) {
      delete store[key];
      await this.persistStore();
    }
  }

  async hasSecret(key: string): Promise<boolean> {
    return Boolean((await this.loadStore())[key]);
  }

  isEncryptionAvailable(): boolean {
    return this.backendAvailable();
  }

  static keyHint(value: string): string {
    return value.length <= 4 ? '••••' : `••••${value.slice(-4)}`;
  }

  async scrubConfig(config: {
    providers?: Array<{ id: string; apiKey?: string; apiKeyHint?: string }>;
  }): Promise<number> {
    let scrubbed = 0;
    for (const provider of config.providers ?? []) {
      if (provider.apiKey) {
        try {
          await this.setSecret(providerSecretKey(provider.id), provider.apiKey);
          provider.apiKeyHint = SecretService.keyHint(provider.apiKey);
        } catch (error) {
          console.error(`Keyring unavailable: API key for provider '${provider.id}' was discarded instead of being stored in plaintext.`, error);
        }
        provider.apiKey = '';
        scrubbed++;
      }
    }
    return scrubbed;
  }
}
