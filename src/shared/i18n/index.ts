// Runtime locale resolver (plan 73 §8.6).
//
// English lives in the generated dictionaries/en.json (see
// scripts/translations/extract-text.mjs); every other shipped locale is a
// lazily loaded JSON dictionary with English fallback. `t()` is synchronous
// once a locale is loaded, so `TEXT` (the Proxy in constants/text.ts) can
// resolve at property-access time in both processes.

import en from './dictionaries/en.json';

export const DEFAULT_LOCALE = 'en';
export const SHIPPED_LOCALES = ['en', 'el', 'es', 'de', 'fr', 'zh-Hans'] as const;
export type ShippedLocale = (typeof SHIPPED_LOCALES)[number];

export type Dictionary = Record<string, string>;

const ENGLISH = en as Dictionary;

const LOADERS: Record<Exclude<ShippedLocale, 'en'>, () => Promise<{ default: Dictionary }>> = {
  el: () => import('./dictionaries/el.json'),
  es: () => import('./dictionaries/es.json'),
  de: () => import('./dictionaries/de.json'),
  fr: () => import('./dictionaries/fr.json'),
  'zh-Hans': () => import('./dictionaries/zh-Hans.json'),
};

const loaded = new Map<ShippedLocale, Dictionary>([['en', ENGLISH]]);
let activeLocale: ShippedLocale = DEFAULT_LOCALE;
let activeDictionary: Dictionary = ENGLISH;
const pluralRules = new Map<ShippedLocale, Intl.PluralRules>();

const SHIPPED_BY_LOWER = new Map<string, ShippedLocale>(
  SHIPPED_LOCALES.map((locale) => [locale.toLowerCase(), locale])
);

export function isShippedLocale(value: unknown): value is ShippedLocale {
  return typeof value === 'string' && SHIPPED_BY_LOWER.has(value.trim().toLowerCase());
}

/** Canonical shipped code, or null when the input is not a shipped locale. */
export function normalizeLocale(value: unknown): ShippedLocale | null {
  return typeof value === 'string' ? SHIPPED_BY_LOWER.get(value.trim().toLowerCase()) ?? null : null;
}

/**
 * Resolve one BCP-47 tag: exact/prefix chain against the shipped set first,
 * then the H14 Simplified-Chinese mapping. A future shipped `zh-Hant` wins
 * the chain before H14 runs.
 */
function resolveLocaleCandidate(candidate: unknown): ShippedLocale | null {
  if (typeof candidate !== 'string') {
    return null;
  }
  const subtags = candidate
    .trim()
    .toLowerCase()
    .split(/[-_]/)
    .filter((part) => part.length > 0);
  if (subtags.length === 0) {
    return null;
  }
  for (let length = subtags.length; length >= 1; length -= 1) {
    const shipped = SHIPPED_BY_LOWER.get(subtags.slice(0, length).join('-'));
    if (shipped !== undefined) {
      return shipped;
    }
  }
  if (subtags[0] !== 'zh') {
    return null;
  }
  const shippedHans = SHIPPED_BY_LOWER.get('zh-hans');
  if (shippedHans === undefined) {
    return null;
  }
  const rest = subtags.slice(1);
  const script = rest.find((part) => /^[a-z]{4}$/.test(part));
  const region = rest.find((part) => /^([a-z]{2}|\d{3})$/.test(part));
  if (
    script === 'hant' ||
    region === 'cn' ||
    region === 'sg' ||
    region === 'tw' ||
    region === 'hk' ||
    region === 'mo'
  ) {
    return shippedHans;
  }
  return null;
}

export function getLocale(): ShippedLocale {
  return activeLocale;
}

/**
 * First-run locale resolution (UX-3): a valid stored choice always wins under
 * the BCP-47 chain; otherwise the OS/browser candidates are tried exact tag
 * first, then progressively shorter tags, with H14 and English as fallbacks.
 */
export function resolveInitialLocale(
  stored: unknown,
  candidates: readonly string[] = []
): ShippedLocale {
  const storedLocale = resolveLocaleCandidate(stored);
  if (storedLocale !== null) {
    return storedLocale;
  }
  for (const candidate of candidates) {
    const resolved = resolveLocaleCandidate(candidate);
    if (resolved !== null) {
      return resolved;
    }
  }
  return DEFAULT_LOCALE;
}

/** Browser locale candidates for the renderer, most preferred first. */
export function browserLocaleCandidates(): string[] {
  if (typeof navigator === 'undefined') {
    return [];
  }
  if (Array.isArray(navigator.languages) && navigator.languages.length > 0) {
    return [...navigator.languages];
  }
  return typeof navigator.language === 'string' && navigator.language.length > 0 ? [navigator.language] : [];
}

/**
 * Load (once) and activate a shipped locale. Unknown codes fall back to
 * English rather than joining a path with an arbitrary string.
 */
export async function setLocale(locale: string): Promise<ShippedLocale> {
  const next = normalizeLocale(locale) ?? DEFAULT_LOCALE;
  if (!loaded.has(next)) {
    try {
      const module = await LOADERS[next as Exclude<ShippedLocale, 'en'>]();
      loaded.set(next, module.default ?? (module as unknown as Dictionary));
    } catch {
      // A missing or half-updated locale chunk must leave the surface usable:
      // every entry awaits this before its first render, so a rejection here
      // is a blank window with no way back.
      return DEFAULT_LOCALE;
    }
  }
  const dictionary = loaded.get(next) ?? ENGLISH;
  // A locale whose dictionary has not been generated yet stays English
  // rather than presenting a half-empty surface.
  if (Object.keys(dictionary).length === 0) {
    activeLocale = DEFAULT_LOCALE;
    activeDictionary = ENGLISH;
    return DEFAULT_LOCALE;
  }
  activeLocale = next;
  activeDictionary = dictionary;
  return next;
}

/** Test seam: drop non-English dictionaries and return to the source locale. */
export function resetLocaleForTests(): void {
  for (const locale of [...loaded.keys()]) {
    if (locale !== DEFAULT_LOCALE) {
      loaded.delete(locale);
    }
  }
  activeLocale = DEFAULT_LOCALE;
  activeDictionary = ENGLISH;
  pluralRules.clear();
}

export function interpolate(text: string, values: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (match, key: string) => {
    const value = values[key];
    return value !== undefined ? String(value) : match;
  });
}

/**
 * Localized two-form plural selection. The pair is already translated, so
 * only the category choice uses the active locale: `zh-Hans` has no `one`
 * category and always takes the plural form; `es`/`fr` `many` maps to the
 * plural form; `en`/`de`/`el` keep the familiar one/other split.
 */
export function pluralize(count: number, singular: string, plural: string): string {
  let rules = pluralRules.get(activeLocale);
  if (!rules) {
    rules = new Intl.PluralRules(activeLocale);
    pluralRules.set(activeLocale, rules);
  }
  return rules.select(count) === 'one' ? singular : plural;
}

/** Resolve one key through the active dictionary, then English, then the key. */
export function t(key: string, values?: Record<string, string | number>): string {
  const candidate = activeDictionary[key];
  const text = typeof candidate === 'string' ? candidate : ENGLISH[key];
  const resolved = typeof text === 'string' ? text : key;
  return values ? interpolate(resolved, values) : resolved;
}
