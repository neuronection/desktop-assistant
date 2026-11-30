import type { AppConfig } from '@shared/config/AppConfig';
import { DEFAULT_LOCALE, normalizeLocale, setLocale } from '@shared/i18n';

/**
 * Boot-time locale activation for every renderer entry. Switching language
 * reloads the window (D3), so this runs once per page load.
 */
export async function applyRendererLocale(config?: Partial<AppConfig> | null): Promise<void> {
  let language = config?.language;
  if (!language && window.electronAPI?.loadConfig) {
    try {
      const loaded = await window.electronAPI.loadConfig();
      language = loaded?.language;
    } catch {
      // keep the source locale
    }
  }
  await setLocale(normalizeLocale(language) ?? DEFAULT_LOCALE);
}
