import type { ComboboxOption } from '@neuronection/assistant-ui/combobox';
import { pickLanguages } from '@shared/languages';
import { TEXT } from '@shared/constants/text';

export const STT_LANGUAGE_CODES = [
  'en', 'de', 'fr', 'es', 'it', 'pt', 'nl', 'pl', 'ru', 'uk',
  'tr', 'el', 'ar', 'he', 'hi', 'zh', 'ja', 'ko', 'sv', 'da',
  'nb', 'fi', 'cs', 'ro', 'hu',
];

export function sttLanguageLabel(entry: { nativeName: string; code: string; flag?: string }): string {
  return entry.flag ? `${entry.flag} ${entry.nativeName} (${entry.code})` : `${entry.nativeName} (${entry.code})`;
}

export function sttLanguageOptions(autoLabel: string): ComboboxOption[] {
  return [
    { value: 'auto', label: autoLabel },
    ...pickLanguages(STT_LANGUAGE_CODES).map((entry) => ({
      value: entry.code,
      label: sttLanguageLabel(entry),
    })),
  ];
}

export function languageComboboxLabels(): {
  searchLabel: string;
  searchPlaceholder: string;
  emptyLabel: string;
} {
  return {
    searchLabel: TEXT.LANGUAGE_PICKER_SEARCH,
    searchPlaceholder: TEXT.LANGUAGE_PICKER_SEARCH,
    emptyLabel: TEXT.LANGUAGE_PICKER_NO_MATCH,
  };
}
