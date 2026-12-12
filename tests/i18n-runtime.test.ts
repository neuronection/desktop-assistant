import { afterEach, describe, expect, it } from 'vitest';
import en from '@shared/i18n/dictionaries/en.json';
import de from '@shared/i18n/dictionaries/de.json';
import el from '@shared/i18n/dictionaries/el.json';
import es from '@shared/i18n/dictionaries/es.json';
import fr from '@shared/i18n/dictionaries/fr.json';
import zhHans from '@shared/i18n/dictionaries/zh-Hans.json';
import {
  DEFAULT_LOCALE,
  SHIPPED_LOCALES,
  getLocale,
  interpolate,
  isShippedLocale,
  normalizeLocale,
  pluralize,
  resetLocaleForTests,
  resolveInitialLocale,
  setLocale,
  t,
} from '@shared/i18n';
import { TEXT } from '@shared/constants/text';
import { DEFAULT_CONFIG, mergeWithDefaults, sanitizeConfigForSave } from '@shared/config/AppConfig';
import { buildSpeechHudMenuTemplate, type SpeechHudMenuActions } from '@main/speechHudMenu';
import type { MenuItemConstructorOptions } from 'electron';

const DICTIONARIES: Record<string, Record<string, string>> = {
  en,
  el: el as Record<string, string>,
  es: es as Record<string, string>,
  de: de as Record<string, string>,
  fr: fr as Record<string, string>,
  'zh-Hans': zhHans as Record<string, string>,
};

function actions(): SpeechHudMenuActions {
  return {
    togglePause: () => undefined,
    stopSpeech: () => undefined,
    endLive: () => undefined,
    openAssistant: () => undefined,
    openHudSettings: () => undefined,
    openSpeechSettings: () => undefined,
    selectSize: () => undefined,
    openQuickActions: () => undefined,
    hideHub: () => undefined,
    selectStyle: () => undefined,
    selectCaptureStyle: () => undefined,
    toggleKeepOnScreen: () => undefined,
  };
}

function menuLabel(template: MenuItemConstructorOptions[], id: string): string | undefined {
  const item = template.find((entry) => entry.id === id);
  return item?.label;
}

afterEach(() => {
  resetLocaleForTests();
});

describe('i18n runtime (plan 73)', () => {
  it('ships exactly six complete dictionaries with the English key set', () => {
    expect(SHIPPED_LOCALES).toEqual(['en', 'el', 'es', 'de', 'fr', 'zh-Hans']);
    expect(Object.keys(DICTIONARIES.en)).toHaveLength(2630);
    for (const locale of SHIPPED_LOCALES) {
      const dictionary = DICTIONARIES[locale];
      const missing = Object.keys(DICTIONARIES.en).filter((key) => !(key in dictionary));
      const extra = Object.keys(dictionary).filter((key) => !(key in DICTIONARIES.en));
      expect({ locale, missing: missing.length, extra: extra.length }).toEqual({ locale, missing: 0, extra: 0 });
    }
  });

  it('switches TEXT through setLocale and falls back to English for an unknown key', async () => {
    expect(getLocale()).toBe(DEFAULT_LOCALE);
    expect(TEXT.TRAY_TOOLTIP).toBe(en.TRAY_TOOLTIP);

    await setLocale('de');
    expect(getLocale()).toBe('de');
    expect(TEXT.TRAY_TOOLTIP).toBe(DICTIONARIES.de.TRAY_TOOLTIP);
    expect(t('NOT_A_REAL_KEY')).toBe('NOT_A_REAL_KEY');

    await setLocale('xx-invalid');
    expect(getLocale()).toBe(DEFAULT_LOCALE);

    await setLocale('es');
    expect(getLocale()).toBe('es');
    expect(TEXT.TRAY_TOOLTIP).toBe(DICTIONARIES.es.TRAY_TOOLTIP);
  });

  it('validates the setting against the shipped set and drops invalid values', () => {
    expect(DEFAULT_CONFIG.language).toBe('en');
    expect(isShippedLocale('zh-Hans')).toBe(true);
    expect(isShippedLocale('zh')).toBe(false);
    expect(normalizeLocale(' de ')).toBe('de');
    expect(normalizeLocale('ZH-HANS')).toBe('zh-Hans');
    expect(normalizeLocale('pt-BR')).toBeNull();
    expect(mergeWithDefaults({ language: 'pt-BR' } as never).language).toBe('en');
    expect(sanitizeConfigForSave({ ...DEFAULT_CONFIG, language: 'xx' } as never).language).toBe('en');
    expect(sanitizeConfigForSave({ ...DEFAULT_CONFIG, language: 'fr' }).language).toBe('fr');
  });

  it('keeps a legacy stored language explicit and a fresh default detectable', () => {
    expect(DEFAULT_CONFIG.languageExplicit).toBe(false);
    expect(mergeWithDefaults({ language: 'de' } as never).languageExplicit).toBe(true);
    expect(mergeWithDefaults({ language: 'de', languageExplicit: false } as never).languageExplicit).toBe(false);
    expect(sanitizeConfigForSave({ ...DEFAULT_CONFIG, languageExplicit: true }).languageExplicit).toBe(true);
  });

  it('interpolates without dropping zero values', () => {
    expect(interpolate('{count} of {total}', { count: 0, total: 2 })).toBe('0 of 2');
  });

  it('picks CLDR categories instead of a fixed English one/other rule', async () => {
    await setLocale('en');
    expect(pluralize(1, 'item', 'items')).toBe('item');
    expect(pluralize(2, 'item', 'items')).toBe('items');

    await setLocale('fr');
    expect(pluralize(1, 'élément', 'éléments')).toBe('élément');
    expect(pluralize(2, 'élément', 'éléments')).toBe('éléments');
    expect(pluralize(1_000_000, 'élément', 'éléments')).toBe('éléments');

    await setLocale('zh-Hans');
    expect(pluralize(1, '条消息', '条消息')).toBe('条消息');
    expect(pluralize(1, 'singular-fixture', 'plural-fixture')).toBe('plural-fixture');
  });

  it('resolves the first-run locale through the BCP-47 chain and H14', () => {
    expect(resolveInitialLocale(undefined, ['zh-Hans-CN'])).toBe('zh-Hans');
    expect(resolveInitialLocale(undefined, ['zh-hans'])).toBe('zh-Hans');
    expect(resolveInitialLocale(undefined, ['ZH-HANS'])).toBe('zh-Hans');
    expect(resolveInitialLocale(undefined, ['zh-TW'])).toBe('zh-Hans');
    expect(resolveInitialLocale(undefined, ['zh-HK'])).toBe('zh-Hans');
    expect(resolveInitialLocale(undefined, ['zh-Hant'])).toBe('zh-Hans');
    expect(resolveInitialLocale(undefined, ['zh-CN'])).toBe('zh-Hans');
    expect(resolveInitialLocale(undefined, ['el-GR', 'de-DE'])).toBe('el');
    expect(resolveInitialLocale(undefined, ['de-AT'])).toBe('de');
    expect(resolveInitialLocale(undefined, ['ja-JP'])).toBe('en');
    expect(resolveInitialLocale(undefined, [])).toBe('en');
  });

  it('keeps a stored explicit choice winning under the same rules', () => {
    expect(resolveInitialLocale('de', ['zh-TW'])).toBe('de');
    expect(resolveInitialLocale('ZH-HANS', ['el-GR'])).toBe('zh-Hans');
    expect(resolveInitialLocale('zh-TW', ['el-GR'])).toBe('zh-Hans');
    expect(resolveInitialLocale('pt-BR', ['el-GR'])).toBe('el');
  });

  it('keeps Chinese in the shared voice catalog and OCR mapping', async () => {
    const { pickLanguages } = await import('@shared/languages');
    const { tesseractLanguage } = await import('@shared/ai/ocr');
    expect(pickLanguages(['zh'])[0]).toMatchObject({ code: 'zh', name: 'Chinese' });
    expect(tesseractLanguage('zh-Hans')).toBe('chi_sim');
  });

  it('builds main-process speech HUD labels in the active locale', async () => {
    await setLocale('de');
    const template = buildSpeechHudMenuTemplate({ style: 'edge', keepOnScreen: false, actions: actions() });
    expect(menuLabel(template, 'hud-open-assistant')).toBe(DICTIONARIES.de.SPEECH_HUD_OPEN_ASSISTANT);
    expect(menuLabel(template, 'hud-open-settings')).toBe(DICTIONARIES.de.SPEECH_HUD_MENU_SETTINGS);
    expect(menuLabel(template, 'hud-size')).toBe(DICTIONARIES.de.HUB_SIZE);
    const styleMenu = template.find((entry) => entry.id === 'hud-style')?.submenu as MenuItemConstructorOptions[];
    expect(styleMenu.find((entry) => entry.id === 'hud-style-card')?.label).toBe(
      DICTIONARIES.de.VOICE_SPEECH_HUD_STYLE_CARD
    );
  });
});
