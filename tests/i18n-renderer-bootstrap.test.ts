// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { applyRendererLocale } from '@renderer/shared/i18nBootstrap';
import { getLocale, resetLocaleForTests } from '@shared/i18n';
import type { AppConfig } from '@shared/config/AppConfig';

afterEach(() => {
  resetLocaleForTests();
  delete (window as unknown as { electronAPI?: unknown }).electronAPI;
});

describe('renderer locale bootstrap (plan 73)', () => {
  it('activates the persisted app.language before the first render', async () => {
    await applyRendererLocale({ language: 'de' } as Partial<AppConfig>);
    expect(getLocale()).toBe('de');
  });

  it('falls back to English for a corrupt saved value', async () => {
    await applyRendererLocale({ language: 'pt-BR' } as unknown as Partial<AppConfig>);
    expect(getLocale()).toBe('en');
  });

  it('reads the config through the preload bridge when no config is passed', async () => {
    (window as unknown as { electronAPI: unknown }).electronAPI = {
      loadConfig: async () => ({ language: 'de' }),
    };
    await applyRendererLocale();
    expect(getLocale()).toBe('de');
  });
});
