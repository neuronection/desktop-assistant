import type { AppConfig } from '@shared/config/AppConfig';
import { browserLocaleCandidates, resolveInitialLocale, setLocale } from '@shared/i18n';

/**
 * Boot-time locale activation for every renderer entry. Switching language
 * reloads the window (D3), so this runs once per page load. Without a stored
 * explicit choice, the browser locale picks the first language (UX-3).
 */
export async function applyRendererLocale(config?: Partial<AppConfig> | null): Promise<void> {
  let language = config?.language;
  let explicit = config?.languageExplicit !== false && language !== undefined;
  if (!language && window.electronAPI?.loadConfig) {
    try {
      const loaded = await window.electronAPI.loadConfig();
      language = loaded?.language;
      explicit = loaded?.languageExplicit !== false && language !== undefined;
    } catch {
      // keep the source locale
    }
  }
  await setLocale(resolveInitialLocale(explicit ? language : undefined, browserLocaleCandidates()));
}
