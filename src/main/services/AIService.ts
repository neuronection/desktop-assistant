// src/main/services/AIService.ts

import { MainConfigService } from '@main/services/ConfigService';
import { SecretService, providerSecretKey } from '@main/services/SecretService';
import { fetchProviderCatalog } from '@main/ai/catalog';
import { LLMProvider, Model } from '@shared/types';
import { isKeylessProvider } from '@shared/ai/local';

export class AIService {
  private configService: MainConfigService;

  constructor() {
    this.configService = MainConfigService.getInstance();
  }

  private isAllowedBaseUrl(provider: LLMProvider): boolean {
    const raw = (provider.apiBase ?? '').trim();
    if (!raw) {
      return false;
    }
    let parsed: URL;
    try {
      parsed = new URL(raw);
    } catch {
      return false;
    }
    if (parsed.protocol === 'https:') {
      return true;
    }
    if (parsed.protocol === 'http:') {
      return ['localhost', '127.0.0.1', '::1', '[::1]'].includes(parsed.hostname);
    }
    return false;
  }

  /**
   * Resolve the provider/base URL/key as one main-owned unit (DA-003): when the
   * renderer sends no new key, the persisted provider row owns the base URL and
   * keyring secret — a renderer-supplied URL can never redirect a stored key.
   */
  async resolveRequestProvider(provider: LLMProvider): Promise<{ provider: LLMProvider; key: string }> {
    const persisted = this.configService.getConfig().providers.find((candidate) => candidate.id === provider.id);
    const suppliedKey = (provider.apiKey ?? '').trim();
    const secretService = SecretService.getInstance();
    const storedKeyFor = async (id: string): Promise<string> => {
      if (!(await secretService.hasSecret(providerSecretKey(id)))) {
        return '';
      }
      return (await secretService.getSecret(providerSecretKey(id))) ?? '';
    };
    if (persisted && !suppliedKey) {
      return { provider: { ...persisted, apiKey: '' }, key: await storedKeyFor(persisted.id) };
    }
    if (!this.isAllowedBaseUrl(provider)) {
      throw new Error("Provider base URL must use https (http is allowed only for local loopback servers).");
    }
    const key = suppliedKey || (await storedKeyFor(provider.id));
    return { provider, key };
  }

  /**
   * Fetches available models from a given provider. Thin delegator —
   * the per-provider branches live in the AI layer (`ai/catalog.ts`,
   * ADR-0018).
   * @param provider The LLM provider configuration.
   * @returns A promise that resolves to an array of Model objects.
   */
  async fetchAvailableModels(provider: LLMProvider): Promise<Model[]> {
    const resolved = await this.resolveRequestProvider(provider);
    if (!resolved.key && !isKeylessProvider(resolved.provider)) {
      throw new Error(`API key for provider '${resolved.provider.name}' is not set. Add the key to fetch the catalog.`);
    }

    try {
      return await fetchProviderCatalog(resolved.provider, resolved.key);
    } catch (error) {
      console.error(`Failed to fetch models for provider ${resolved.provider.name}:`, error);
      return [];
    }
  }
}
