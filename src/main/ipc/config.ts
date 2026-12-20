import { BrowserWindow } from 'electron';
import type { AppConfig } from '@shared/config/AppConfig';
import { parseImportedConfigJson, sanitizeConfigPatch } from '@main/security/configPatch';
import type { Settings, SettingsOpenTarget } from '@shared/types';
import { ResidencyService } from '@main/services/ResidencyService';
import type { MainConfigService } from '@main/services/ConfigService';
import type { WindowManager } from '@main/window';
import type { HotkeyService } from '@main/services/HotkeyService';
import { register } from './register';
import { IPC } from '@shared/ipc/registry';
import { setLocale } from '@shared/i18n';
import type { TrayManager } from '@main/tray';
import { withPersonaLocalizeAvailability } from '@shared/ai/personaLocalize';

/** Every channel this module registers (the teardown list consumes this). */

export interface ConfigIpcDeps {
  configService: MainConfigService;
  windowManager: WindowManager;
  hotkeyService: HotkeyService;
  trayManager: Pick<TrayManager, 'refreshMenu'>;
}

/** D3: activate a changed locale, refresh main labels, reload every renderer. */
async function applyLanguageChange(deps: ConfigIpcDeps, previous: string): Promise<void> {
  const { configService, trayManager } = deps;
  const next = configService.getConfig().language;
  if (next === previous) {
    return;
  }
  await setLocale(next);
  configService.localizeHotkeyLabels();
  deps.hotkeyService.refreshLabels();
  trayManager.refreshMenu();
  setImmediate(() => {
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed()) {
        window.webContents.reload();
      }
    }
  });
}

/**
 * One main-validated config apply path: persists the patch and applies every
 * config-driven side effect (config broadcast, language reload, window
 * transparency, speech HUD, autostart, hotkeys). `preserveOnboarding` keeps
 * the main-owned onboarding block for ordinary saves; the setup wizard
 * passes the completion metadata it wants persisted.
 */
export async function applyConfigPatch(
  deps: ConfigIpcDeps,
  incoming: Partial<AppConfig>,
  options: { preserveOnboarding?: boolean; allowSetupTools?: boolean } = {}
): Promise<void> {
  const { configService, windowManager, hotkeyService } = deps;
  const preserveOnboarding = options.preserveOnboarding !== false;
  const current = configService.getConfig();
  const sanitized = sanitizeConfigPatch(incoming, current, { allowSetupTools: options.allowSetupTools });
  const config: Partial<AppConfig> = preserveOnboarding
    ? { ...sanitized, onboarding: current.onboarding }
    : sanitized;
  const previousTransparent = configService.getConfig().window?.transparent;
  const previousAutostart = configService.getConfig().preferences?.autostart ?? false;
  const previousVoice = configService.getConfig().voice;
  const previousProviders = configService.getConfig().providers;
  const previousLanguage = configService.getConfig().language;
  await configService.updateConfig(config);

  const broadcastConfig = configService.getConfig();
  BrowserWindow.getAllWindows().forEach(window => {
    window.webContents.send('config-updated', broadcastConfig);
  });

  await applyLanguageChange(deps, previousLanguage);

  if (config.window && config.window.transparent !== previousTransparent) {
    void windowManager.recreateMainWindow();
  }

  if (config.voice) {
    const nextVoice = configService.getConfig().voice;
    if (previousVoice?.speechHudPosture !== nextVoice?.speechHudPosture) {
      windowManager.resetSpeechHudOverrides();
    }
    const shapeKeys = [
      'speechHudStyle',
      'speechHudEdgeSide',
      'speechHudEdgeRatio',
      'speechHudDotXRatio',
      'speechHudDotYRatio',
      'speechHudCorner',
      'speechHudPosture',
      'hudSizePreset',
      'hudCustomSize',
      'hudPreset',
      'hudTextScale',
      'hubDockText',
      'hubDockWidth',
    ] as const;
    const shapeChanged = shapeKeys.some(
      (key) => JSON.stringify(previousVoice?.[key]) !== JSON.stringify(nextVoice?.[key])
    );
    const protectionChanged = previousVoice?.hudContentProtection !== nextVoice?.hudContentProtection;
    if (shapeChanged) {
      windowManager.applySpeechHudStyle();
    } else {
      if (protectionChanged) {
        windowManager.applyHudContentProtection();
      }
      windowManager.refreshSpeechHud();
    }
  }

  const nextAutostart = configService.getConfig().preferences?.autostart ?? false;
  if (nextAutostart !== previousAutostart) {
    ResidencyService.getInstance().apply(nextAutostart);
  }

  hotkeyService.registerAll();
  const nextProviders = configService.getConfig().providers;
  const trayChanged = Boolean(config.voice) || JSON.stringify(previousProviders) !== JSON.stringify(nextProviders);
  if (trayChanged && previousLanguage === configService.getConfig().language) {
    deps.trayManager.refreshMenu();
  }
}

export function registerConfigIpc(deps: ConfigIpcDeps): void {
  const { configService, windowManager } = deps;

  register(IPC['config:load'], async () => {
    try {
      return withPersonaLocalizeAvailability(configService.getConfig());
    } catch (error) {
      console.error('Failed to load config via IPC:', error);
      return null;
    }
  });

  register(IPC['config:save'], async (event, config: Partial<AppConfig>) => {
    try {
      await applyConfigPatch(deps, config);
      return true;
    } catch (error) {
      console.error('Failed to save config via IPC:', error);
      throw error;
    }
  });

  register(IPC['config:reset'], async (_event) => {
    try {
      const previousLanguage = configService.getConfig().language;
      await configService.resetToDefaults()
      await applyLanguageChange(deps, previousLanguage);
      deps.trayManager.refreshMenu();
      ResidencyService.getInstance().apply(configService.getConfig().preferences?.autostart ?? false);
    } catch (error) {
      console.error('Failed to save config via IPC:', error);
      throw error;
    }
  });

  register(IPC['config:export'], async (_event) => {
    try {
      return await configService.exportConfig();
    } catch (error) {
      console.error('Failed to save config via IPC:', error);
      throw error;
    }
  });

  register(IPC['config:import'], async (_event, configJson: string) => {
    try {
      const parsed = parseImportedConfigJson(configJson);
      if (!parsed) {
        return false;
      }
      await applyConfigPatch(deps, parsed, { preserveOnboarding: false });
      return true;
    } catch (error) {
      console.error('Failed to import config:', error);
      return false;
    }
  });

  register(IPC['settings:open'], async (_event, target?: SettingsOpenTarget) => {
    windowManager.showSettingsWindow(target);
  });

  register(IPC['settings:save'], async (_event, settings: Settings) => {
    try {
      const current = configService.getConfig();
      await configService.saveSettings(sanitizeConfigPatch(settings, current));
      return { success: true };
    } catch (error) {
      console.error('Failed to save settings via IPC:', error);
      return { success: false, error: (error as Error).message };
    }
  });
}
