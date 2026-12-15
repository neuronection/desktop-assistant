import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  PERSONA_MEDIA_PRIVILEGES,
  createPersonaMediaProtocolHandler,
  registerPersonaMediaProtocol,
  registerPersonaMediaScheme,
  type PersonaMediaProtocolTarget,
  type PersonaMediaReader,
} from '@main/services/PersonaMediaProtocol';
import { personaMediaUrl } from '@shared/personas';

vi.mock('electron', () => ({
  app: { isPackaged: false, getPath: () => '/tmp' },
  protocol: { registerSchemesAsPrivileged: vi.fn(), handle: vi.fn() },
}));

const KEY = 'a'.repeat(64);

function target(): PersonaMediaProtocolTarget & {
  registerSchemesAsPrivileged: ReturnType<typeof vi.fn>;
  handle: ReturnType<typeof vi.fn>;
} {
  return { registerSchemesAsPrivileged: vi.fn(), handle: vi.fn() };
}

function reader(result: { data: Buffer; mime: string } | null): PersonaMediaReader {
  return { read: vi.fn(async () => result) };
}

const request = (url: string): Request => ({ url }) as Request;

describe('persona-media protocol (plan 253)', () => {
  it('declares the scheme privileged and registers before app.whenReady', () => {
    const sink = target();
    registerPersonaMediaScheme(sink);
    expect(sink.registerSchemesAsPrivileged).toHaveBeenCalledWith([
      { scheme: 'persona-media', privileges: { ...PERSONA_MEDIA_PRIVILEGES } },
    ]);
    expect(PERSONA_MEDIA_PRIVILEGES).toMatchObject({
      standard: true,
      secure: true,
      supportFetchAPI: true,
    });

    const bind = target();
    registerPersonaMediaProtocol({ read: async () => null }, bind);
    expect(bind.handle).toHaveBeenCalledWith('persona-media', expect.any(Function));

    const source = readFileSync(join(process.cwd(), 'src/main/main.ts'), 'utf8');
    const scheme = source.indexOf('registerPersonaMediaScheme()');
    const ready = source.indexOf('app.whenReady()');
    expect(scheme).toBeGreaterThan(-1);
    expect(ready).toBeGreaterThan(-1);
    expect(scheme).toBeLessThan(ready);
  });

  it('serves original and thumbnail assets with immutable safe headers', async () => {
    const cache = reader({ data: Buffer.from('abc'), mime: 'image/png' });
    const handler = createPersonaMediaProtocolHandler(cache);
    for (const url of [personaMediaUrl(KEY), personaMediaUrl(KEY, true)]) {
      const response = await handler(request(url));
      expect(response.status).toBe(200);
      expect(response.headers.get('Content-Type')).toBe('image/png');
      expect(response.headers.get('Content-Length')).toBe('3');
      expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
      expect(response.headers.get('Cache-Control')).toContain('immutable');
      expect(Buffer.from(await response.arrayBuffer()).toString()).toBe('abc');
    }
    expect(cache.read).toHaveBeenCalledWith(KEY, 'original');
    expect(cache.read).toHaveBeenCalledWith(KEY, 'thumb');
  });

  it('answers 404 for traversal, unknown assets, malformed and foreign URLs without reading', async () => {
    const cache = reader({ data: Buffer.from('x'), mime: 'image/png' });
    const handler = createPersonaMediaProtocolHandler(cache);
    for (const url of [
      'persona-media://asset/nothex',
      'persona-media://asset/..%2F..%2Fetc%2Fpasswd',
      'persona-media://asset/../etc/passwd',
      `persona-media://asset/${KEY.toUpperCase()}`,
      `persona-media://asset/${KEY}/original`,
      `persona-media://asset/${KEY}/thumb/extra`,
      `persona-media://asset/${KEY}?thumb=1`,
      `persona-media://asset/${KEY}/thumb#x`,
      `persona-media://other/${KEY}`,
      `https://asset/${KEY}`,
      'persona-media://asset/',
      'persona-media://',
      'not a url',
      `file:///tmp/${KEY}`,
    ]) {
      expect((await handler(request(url))).status, url).toBe(404);
    }
    expect(cache.read).not.toHaveBeenCalled();
  });

  it('answers 404 for an unknown/cross-profile asset and never throws', async () => {
    const handler = createPersonaMediaProtocolHandler(reader(null));
    expect((await handler(request(personaMediaUrl(KEY)))).status).toBe(404);
    const failing: PersonaMediaReader = {
      read: async () => {
        throw new Error('boom');
      },
    };
    const broken = createPersonaMediaProtocolHandler(failing);
    expect((await broken(request(personaMediaUrl(KEY)))).status).toBe(404);
    expect((await broken(request(personaMediaUrl(KEY, true)))).status).toBe(404);
  });

  it('allows persona-media only in the settings and launcher CSP img-src', () => {
    const rendererDir = join(process.cwd(), 'src/renderer');
    const cspOf = (file: string): string => {
      const html = readFileSync(join(rendererDir, file), 'utf8');
      const match = /<meta http-equiv="Content-Security-Policy" content="([^"]+)">/.exec(html);
      if (!match) throw new Error(`${file} carries no CSP meta`);
      return match[1];
    };
    for (const file of ['settings.html', 'index.html']) {
      expect(cspOf(file), file).toContain("img-src 'self' data: persona-media:;");
    }
    for (const file of ['pack-window.html', 'result-viewer.html', 'hub-popover.html', 'transport-popover.html']) {
      expect(cspOf(file), file).not.toContain('persona-media:');
    }
  });
});
