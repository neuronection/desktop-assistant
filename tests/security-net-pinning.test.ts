import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const lookupMock = vi.fn();
vi.mock('dns/promises', () => ({
  lookup: (host: string, options: unknown) => lookupMock(host, options),
}));

import { assertPublicResolvedUrl, followPublicRedirects, isBlockedByRobots } from '@main/ai/tools/net-guard';
import { downloadFileTool } from '@main/ai/tools/native/download-file';

beforeEach(() => {
  lookupMock.mockReset();
  lookupMock.mockResolvedValue([{ address: '93.184.216.34', family: 4 }]);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('SSRF DNS pinning and robots ordering (DA-012)', () => {
  it('pins the validated DNS address through the fetch dispatcher', async () => {
    const fetchMock = vi.fn(async () => new Response('ok', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await followPublicRedirects('https://public.example/page');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const init = fetchMock.mock.calls[0][1] as { redirect?: string; dispatcher?: unknown };
    expect(init.redirect).toBe('manual');
    expect(init.dispatcher).toBeTruthy();
  });

  it('blocks special-purpose ranges before any request', async () => {
    await expect(assertPublicResolvedUrl('https://224.0.0.1/x')).rejects.toThrow(/private\/local/);
    lookupMock.mockResolvedValue([{ address: '198.18.0.1', family: 4 }]);
    await expect(assertPublicResolvedUrl('https://special.example/x')).rejects.toThrow(/private\/local/);
  });

  it('validates a robots.txt redirect hop and never follows it onto a private address', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/robots.txt' } }));
    vi.stubGlobal('fetch', fetchMock);
    expect(await isBlockedByRobots(new URL('https://public.example/files/a.pdf'))).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('download_file validates DNS before fetching robots.txt or content', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'da-ssrf-'));
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    lookupMock.mockResolvedValue([{ address: '127.0.0.1', family: 4 }]);
    try {
      const result = await downloadFileTool.exec(
        { url: 'https://rebind.example/secret', path: join(dir, 'secret') },
        { grantedRoots: [dir] }
      );
      expect(result).toMatch(/^Error:/);
      expect(result).toContain('private/local');
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
