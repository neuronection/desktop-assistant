import { describe, expect, it } from 'vitest';
import { ALL_BUNDLED_PACKS } from '@packs';

const SHIPPED = ['en', 'el', 'es', 'de', 'fr', 'zh-Hans'];

interface LocalizedManifest {
  id: string;
  i18n: { defaultLocale: string; locales: Record<string, Record<string, string>> };
}

describe('bundled pack manifests ship all six interface locales (plan 73 I7)', () => {
  it('has the same string set in every locale and translated titles', () => {
    for (const raw of ALL_BUNDLED_PACKS) {
      const manifest = raw as LocalizedManifest;
      const source = manifest.i18n.locales[manifest.i18n.defaultLocale];
      expect(Object.keys(manifest.i18n.locales).sort()).toEqual([...SHIPPED].sort());
      for (const locale of SHIPPED) {
        const dictionary = manifest.i18n.locales[locale];
        expect({ pack: manifest.id, locale, missing: Object.keys(source).filter((key) => !(key in dictionary)).length }).toEqual({
          pack: manifest.id,
          locale,
          missing: 0,
        });
        expect({ pack: manifest.id, locale, extra: Object.keys(dictionary).filter((key) => !(key in source)).length }).toEqual({
          pack: manifest.id,
          locale,
          extra: 0,
        });
      }
      expect(manifest.i18n.locales.de.title).not.toBe(source.title);
      expect(manifest.i18n.locales['zh-Hans'].description).not.toBe(source.description);
    }
  });
});
