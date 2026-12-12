// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { settingsNavItems } from '@renderer/settings-react/SettingsApp';

const repo = resolve(__dirname, '..');

interface SettingsMapProductTab {
  id: string;
  admin?: boolean;
}

interface SettingsMap {
  products: Record<string, { tabs: SettingsMapProductTab[] }>;
}

interface AdminRouteManifest {
  schema: number;
  product: string;
  generated_by: string;
  routes: unknown[];
}

interface AdminSurface {
  products: Record<
    string,
    {
      status?: string;
      implemented_scopes?: string[];
      permission_source?: string;
      user_management?: boolean;
      route_manifest?: string | null;
    }
  >;
  resources: Array<{
    id: string;
    product_configs?: Record<string, unknown>;
  }>;
}

function readJson<T>(relativePath: string): T {
  return JSON.parse(readFileSync(join(repo, relativePath), 'utf8')) as T;
}

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'generated') {
        continue;
      }
      out.push(...sourceFiles(full));
    } else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) {
      out.push(full);
    }
  }
  return out;
}

function offendingLines(pattern: RegExp, files: string[]): string[] {
  const offenders: string[] = [];
  for (const file of files) {
    readFileSync(file, 'utf8')
      .split('\n')
      .forEach((line, index) => {
        if (pattern.test(line)) {
          offenders.push(`${relative(repo, file)}:${index + 1}: ${line.trim()}`);
        }
      });
  }
  return offenders;
}

describe('desktop admin surface (plan 88c)', () => {
  it('commits an empty admin-route manifest', () => {
    const manifest = readJson<AdminRouteManifest>('contracts/admin-routes.json');

    expect(manifest.schema).toBe(1);
    expect(manifest.product).toBe('desktop-assistant');
    expect(manifest.generated_by).toBe('scripts/generate-admin-routes.py');
    expect(manifest.routes).toEqual([]);
  });

  it('keeps the shipped settings nav equal to the settings-map local tabs', () => {
    const map = readJson<SettingsMap>('contracts/settings-map.json');
    const declared = map.products['desktop-assistant'].tabs;

    const nav = settingsNavItems();
    expect(nav.map((item) => item.id)).toEqual(declared.map((tab) => tab.id));
    expect(declared.filter((tab) => tab.admin === true)).toEqual([]);
    expect(
      nav.filter((item) =>
        /\b(admin|users?)\b/i.test(`${item.id} ${item.label} ${item.description ?? ''}`),
      ),
    ).toEqual([]);
  });

  it('has no user-management or admin route in source', () => {
    const files = sourceFiles(join(repo, 'src'));
    const forbidden: Array<[RegExp, string]> = [
      [/\/settings\/users/, 'user-management settings route'],
      [/settings\?tab=users/, 'user-management query route'],
      [/settings\/users/, 'user-management settings route'],
      [/tab=users/, 'user-management query route'],
      [/\/admin\//, 'admin route'],
      [/["'`]\/admin["'`]/, 'admin route'],
      [/AdminUserTable/, 'shared admin user table'],
      [/admin-user-table/, 'shared admin user table'],
    ];

    const found = forbidden.flatMap(([pattern, reason]) =>
      offendingLines(pattern, files).map((line) => `${reason} — ${line}`),
    );
    expect(found).toEqual([]);
  });

  it('declares only app-local settings detail routes', () => {
    const routeSource = readFileSync(
      join(repo, 'src/renderer/settings-react/apps/route.ts'),
      'utf8',
    );
    const kinds = [...routeSource.matchAll(/kind:\s*'([^']+)'/g)].map((match) => match[1]);
    expect(kinds.sort()).toEqual(['app-detail', 'pack-config', 'pack-runs', 'sources']);
  });

  it('keeps the desktop product and its persona rows out of the admin surface', () => {
    const surface = readJson<AdminSurface>('contracts/admin-surface.json');
    expect(surface.products['desktop-assistant']).toEqual(
      expect.objectContaining({
        status: 'n/a',
        implemented_scopes: [],
        permission_source: 'n/a',
        user_management: false,
        route_manifest: null,
      }),
    );
    const personas = surface.resources.find((resource) => resource.id === 'tools.personas');
    expect(personas).toBeDefined();
    expect(personas?.product_configs?.['desktop-assistant']).toBeUndefined();
    expect(personas?.product_configs?.['career-assistant']).toBeDefined();
  });
});
