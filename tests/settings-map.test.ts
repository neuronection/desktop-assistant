import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const repo = resolve(__dirname, '..');

interface SettingsMapDomain {
  id: string;
  group: string;
  home: { tab: string | null; section: string | null };
  adopters: Record<string, string>;
}

interface SettingsMapTab {
  id: string;
  group: string;
  admin?: boolean;
  domains?: string[];
}

interface SettingsMap {
  domains: SettingsMapDomain[];
  products: Record<
    string,
    {
      tabs: SettingsMapTab[];
      target_tabs: string[];
    }
  >;
}

function readMap(): SettingsMap {
  return JSON.parse(readFileSync(join(repo, 'contracts/settings-map.json'), 'utf8')) as SettingsMap;
}

describe('desktop settings map — personas placement', () => {
  it('declares tools.personas in the tools group with the shipped adopter line', () => {
    const map = readMap();
    const domain = map.domains.find((entry) => entry.id === 'tools.personas');

    expect(domain).toBeDefined();
    expect(domain?.group).toBe('tools');
    expect(domain?.home).toEqual({ tab: 'tools', section: 'personas' });
    expect(domain?.adopters['desktop-assistant']).toMatch(/^aligned/);
    expect(domain?.adopters['career-assistant']).toMatch(/^aligned/);
  });

  it('ships a personas tab in the tools group and lists it in target_tabs', () => {
    const map = readMap();
    const product = map.products['desktop-assistant'];
    const tab = product.tabs.find((entry) => entry.id === 'personas');

    expect(tab).toEqual(
      expect.objectContaining({
        id: 'personas',
        group: 'tools',
        sections: [{ id: 'personas', domains: ['tools.personas'] }],
      })
    );
    expect(tab?.admin).toBeUndefined();
    expect(product.target_tabs).toContain('personas');
    expect(product.target_tabs.indexOf('personas')).toBe(product.target_tabs.indexOf('tools') + 1);
  });

  it('does not declare an admin tab for personas', () => {
    const map = readMap();
    const product = map.products['desktop-assistant'];
    expect(product.tabs.filter((entry) => entry.admin === true)).toEqual([]);
  });
});
