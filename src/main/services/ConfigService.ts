import { join } from 'path';
import { getAppDataPath } from '@main/utils/config';
import { AppConfig, DEFAULT_CONFIG, mergeWithDefaults, sanitizeConfigForSave } from '@shared/config/AppConfig';
import { localizeHotkeys } from '@shared/shortcuts';
import { upgradeConfig } from '@shared/config/configVersion';
import { LLMProvider, Settings, UiState, WindowStateData } from '@shared/types';
import { v4 as uuidv4 } from 'uuid';
import { isDemoLaunch } from '@main/demo';
import { SecretService, providerSecretKey } from '@main/services/SecretService';
import { readJsonFile, writeJsonAtomic } from '@main/utils/jsonStore';
import { logLine } from '@main/log';

function validateProviders(providers: LLMProvider[]): void {
  const providerNames = new Map<string, string>();
  for (const provider of providers) {
    const name = (provider.name ?? '').trim();
    if (!name) {
      throw new Error('Provider name is required.');
    }
    const nameKey = name.toLowerCase();
    if (providerNames.has(nameKey)) {
      throw new Error(`A provider named "${name}" already exists.`);
    }
    providerNames.set(nameKey, provider.id);

    const modelIds = new Set<string>();
    const modelNames = new Set<string>();
    const models = [
      ...(provider.availableModels ?? []),
      ...(provider.customModels ?? []),
    ];
    for (const model of models) {
      const id = (model.id ?? '').trim();
      if (id) {
        const idKey = id.toLowerCase();
        if (modelIds.has(idKey)) {
          throw new Error(
            `A model with id "${id}" already exists on "${name}".`,
          );
        }
        modelIds.add(idKey);
      }
      const label = (model.name ?? '').trim();
      if (label) {
        const labelKey = label.toLowerCase();
        if (modelNames.has(labelKey)) {
          throw new Error(
            `A model named "${label}" already exists on "${name}".`,
          );
        }
        modelNames.add(labelKey);
      }
    }
  }
}

export class MainConfigService {
  private static instance: MainConfigService;
  private config: AppConfig;
  private configPath: string;
  private windowState: WindowStateData;
  private windowStatePath: string;
  /**
   * Monotonic config revision (plan 26 S1): bumped on every persisted
   * mutation, consumed by the decision resolver's per-revision cache.
   */
  private revision = 0;
  private loadWarning: string | null = null;


  private constructor() {
    this.config = { ...DEFAULT_CONFIG };
    this.windowState = {
      position: null,
      rememberedBounds: null,
      desktopBounds: null,
      desktopMaximized: false,
    };
    this.configPath = this.getConfigPath('config.json');
    this.windowStatePath = this.getConfigPath('window-state.json');
  }

  static getInstance(): MainConfigService {
    if (!MainConfigService.instance) {
      MainConfigService.instance = new MainConfigService();
    }
    return MainConfigService.instance;
  }
  private recordLoadWarning(message: string): void {
    this.loadWarning = this.loadWarning ? `${this.loadWarning}; ${message}` : message;
    console.error(message);
    logLine('error', message);
  }

  getLoadWarning(): string | null {
    return this.loadWarning;
  }

  async loadWindowState(): Promise<void> {
    const reset = { position: null, rememberedBounds: null, desktopBounds: null, desktopMaximized: false };
    const result = await readJsonFile<Record<string, unknown>>(this.windowStatePath, {
      quarantine: true,
      isValid: (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value),
    });
    if (result.status === 'ok') {
      this.windowState = {
        ...this.windowState,
        ...result.value,
      };
      return;
    }
    if (result.status === 'missing') {
      console.log('No window state file found, using defaults');
      await this.saveWindowState();
      return;
    }
    this.windowState = reset;
    this.recordLoadWarning(
      result.status === 'corrupt'
        ? `Window state was corrupt and reset (backup: ${result.backupPath ?? 'unavailable'}): ${result.error}`
        : `Window state could not be read and was reset: ${result.error}`
    );
    await this.saveWindowState();
  }

  async saveWindowState(): Promise<void> {
    try {
      await writeJsonAtomic(this.windowStatePath, this.windowState, { mode: 0o600 });
    } catch (error) {
      console.error('Failed to save window state:', error);
    }
  }
  // =============================================================================
  // CONFIGURATION MANAGEMENT
  // =============================================================================

  async loadConfig(): Promise<void> {
    await this.loadWindowState();

    try {
      const result = await readJsonFile<Record<string, unknown>>(this.configPath, {
        quarantine: true,
        isValid: (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value),
      });
      if (result.status === 'ok') {
        this.config = mergeWithDefaults(upgradeConfig(result.value) as Partial<AppConfig>);
        // Demo workspaces keep the documented fake local credential in
        // their isolated config (demo.ts: "not a secret") — scrubbing it
        // into the keyring would break demo turns on keyring-less hosts.
        if (!isDemoLaunch(process.argv)) {
          const scrubbed = await SecretService.getInstance().scrubConfig(this.config);
          if (scrubbed > 0) {
            console.log(`Migrated ${scrubbed} API key(s) from config.json to OS-protected storage`);
          }
        }
        await this.saveConfig();
        console.log('Config loaded and merged successfully');
      } else if (result.status === 'missing') {
        console.log('No config file found, using defaults');
        this.config = { ...DEFAULT_CONFIG };
        await this.saveConfig();
      } else {
        this.config = { ...DEFAULT_CONFIG };
        this.recordLoadWarning(
          result.status === 'corrupt'
            ? `Configuration was corrupt and reset to defaults (backup: ${result.backupPath ?? 'unavailable'}): ${result.error}`
            : `Configuration could not be read and was reset to defaults: ${result.error}`
        );
        await this.saveConfig();
      }
    } catch (error) {
      console.error('Failed to load config:', error);
      this.config = { ...DEFAULT_CONFIG };
    }
  }
  async saveConfig(): Promise<void> {
    try {
      if (!isDemoLaunch(process.argv)) {
        await SecretService.getInstance().scrubConfig(this.config);
      }
      this.config = sanitizeConfigForSave(this.config);
      await writeJsonAtomic(this.configPath, this.config, { mode: 0o600 });
      this.revision += 1;
    } catch (error) {
      console.error('Failed to save config:', error);
      throw error;
    }
  }

  async saveSettings(settings: Settings): Promise<void> {
    this.config = { ...this.config, ...settings };
    await this.saveConfig();
  }

  // =============================================================================
  // GETTERS
  // =============================================================================

  getConfig(): AppConfig {
    return { ...this.config };
  }

  /** Re-derive built-in hotkey labels from the active locale without touching accelerators. */
  localizeHotkeyLabels(): void {
    this.config = { ...this.config, hotkeys: localizeHotkeys(this.config.hotkeys) };
  }

  /** Monotonic config revision — changes only on persisted mutations. */
  getRevision(): number {
    return this.revision;
  }

  getTheme(): string {
    return this.config.theme;
  }

  getApiSettings(): LLMProvider | null {
    const defaultProviderId = this.config.defaultProviderId;
    if (!defaultProviderId) {
      return null;
    }
    const provider = this.config.providers.find(p => p.id === defaultProviderId);
    return provider || null;
  }

  getLLMProviders(): LLMProvider[] {
    return [...this.config.providers];
  }

  getDefaultLLMProviderId(): string | null {
    return this.config.defaultProviderId;
  }

  getWindowSettings() {
    return { 
      ...this.config.window,
      ...this.windowState 
    };
  }

  getHotkeySettings() {
    return { ...this.config.hotkeys };
  }

  // =============================================================================
  // SETTERS
  // =============================================================================


  async updateConfig(updates: Partial<AppConfig>): Promise<void> {
    if (updates.providers !== undefined) {
      validateProviders(updates.providers);
      for (const provider of updates.providers) {
        const existing = this.config.providers.find((candidate) => candidate.id === provider.id);
        if (
          existing &&
          !provider.apiKey &&
          (existing.type !== provider.type || (existing.apiBase ?? '') !== (provider.apiBase ?? ''))
        ) {
          await SecretService.getInstance().deleteSecret(providerSecretKey(provider.id));
          provider.apiKeyHint = undefined;
        }
      }
    }
    this.config = { ...this.config, ...updates };
    await this.saveConfig();
  }

  async updateTheme(theme: string): Promise<void> {
    this.config.theme = theme as any;
    await this.saveConfig();
  }

  async setDefaultLLMProvider(id: string): Promise<void> {
    // Checking if the provider exists in the list
    if (this.config.providers.some(p => p.id === id)) {
      this.config.defaultProviderId = id;
      await this.saveConfig();
    } else {
      throw new Error(`Provider with ID ${id} not found.`);
    }
  }

  async addLLMProvider(providerData: Omit<LLMProvider, 'id'>): Promise<LLMProvider> {
    const newProvider: LLMProvider = {
      ...providerData,
      name: (providerData.name ?? '').trim(),
      id: uuidv4(),
    };
    validateProviders([...this.config.providers, newProvider]);

    this.config.providers.push(newProvider);
    
    if (this.config.providers.length === 1) {
        this.config.defaultProviderId = newProvider.id;
    }

    await this.saveConfig();
    return newProvider;
  }
  async updateLLMProvider(providerToUpdate: LLMProvider): Promise<void> {
    const index = this.config.providers.findIndex(p => p.id === providerToUpdate.id);
    if (index > -1) {
      const normalized = {
        ...providerToUpdate,
        name: (providerToUpdate.name ?? '').trim(),
      };
      const existing = this.config.providers[index];
      const endpointChanged =
        existing.type !== normalized.type || (existing.apiBase ?? '') !== (normalized.apiBase ?? '');
      if (endpointChanged && !normalized.apiKey) {
        await SecretService.getInstance().deleteSecret(providerSecretKey(normalized.id));
        normalized.apiKeyHint = undefined;
      }
      const next = [...this.config.providers];
      next[index] = normalized;
      validateProviders(next);
      this.config.providers[index] = normalized;
      await this.saveConfig();
    } else {
      throw new Error(`Provider with ID ${providerToUpdate.id} not found for update.`);
    }
  }

  async deleteLLMProvider(id: string): Promise<void> {
    const providers = this.config.providers;
    
    if (providers.length <= 1) {
        throw new Error("Cannot delete the last provider.");
    }
    
    const initialLength = providers.length;
    this.config.providers = providers.filter(p => p.id !== id);
    await SecretService.getInstance().deleteSecret(providerSecretKey(id));

    if (this.config.providers.length === initialLength) {
        throw new Error(`Provider with ID ${id} not found for deletion.`);
    }
    if (this.config.defaultProviderId === id) {
      this.config.defaultProviderId = this.config.providers.length > 0 ? this.config.providers[0].id : null;
    }
    await this.saveConfig();
  }

  /** Chrome visibility (plan 78): a window-state read, never a config knob. */
  uiState(): UiState {
    return {
      ...(this.windowState.launcherHistoryVisible !== undefined
        ? { launcherHistoryVisible: this.windowState.launcherHistoryVisible }
        : {}),
      ...(this.windowState.desktopHistoryVisible !== undefined
        ? { desktopHistoryVisible: this.windowState.desktopHistoryVisible }
        : {}),
      ...(this.windowState.desktopSidebarCollapsed !== undefined
        ? { desktopSidebarCollapsed: this.windowState.desktopSidebarCollapsed }
        : {}),
      ...(this.windowState.inspectorVisible !== undefined ? { inspectorVisible: this.windowState.inspectorVisible } : {}),
      ...(this.windowState.inspectorTab !== undefined ? { inspectorTab: this.windowState.inspectorTab } : {}),
    };
  }

  async updateWindowSettings(settings: Partial<WindowStateData>): Promise<void> {
    this.windowState = { ...this.windowState, ...settings };
    await this.saveWindowState();
  }


  async updateWindowBounds(bounds: { x: number; y: number; width: number; height: number }): Promise<void> {
    this.windowState = {
      ...this.windowState,
      rememberedBounds: bounds,
      position: { x: bounds.x, y: bounds.y }
    };
    await this.saveWindowState();
    
    // Update the dimensions in the main config (if needed)
    this.config.window.dimensions = {
      ...this.config.window.dimensions,
      width: bounds.width,
      height: bounds.height
    };
    await this.saveConfig();
  }

  // =============================================================================
  // UTILITIES
  // =============================================================================

  public getConfigPath(filename: string): string {
    return join(getAppDataPath(), filename);
  }

  resetToDefaults(): void {
    this.config = { ...DEFAULT_CONFIG };
    void this.saveConfig().catch(() => undefined);
  }

  exportConfig(): string {
    return JSON.stringify(this.config, null, 2);
  }

  async importConfig(configJson: string): Promise<boolean> {
    try {
      const importedConfig = JSON.parse(configJson);
      // Basic validation
      if (typeof importedConfig === 'object' && importedConfig !== null) {
        this.config = mergeWithDefaults(upgradeConfig(importedConfig) as Partial<AppConfig>);
        await this.saveConfig();
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  public async updateConfigSection<K extends keyof AppConfig>(
    section: K,
    updates: AppConfig[K] extends object 
      ? Partial<AppConfig[K]> 
      : AppConfig[K]
  ): Promise<void> {
    const currentValue = this.config[section];
    
    if (currentValue && typeof currentValue === 'object' && !Array.isArray(currentValue)) {
      // Object type - merge with spread
      this.config[section] = { 
        ...currentValue, 
        ...(updates as Partial<AppConfig[K]>) 
      } as AppConfig[K];
    } else {
      // Primitive type - direct assignment
      this.config[section] = updates as AppConfig[K];
    }
    
    await this.saveConfig();
  }

}

