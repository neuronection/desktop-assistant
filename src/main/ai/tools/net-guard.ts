import { isIP } from 'net';
import { lookup } from 'dns/promises';
import type { LookupAddress } from 'dns';
import { Agent } from 'undici';

const ROBOTS_TIMEOUT_MS = 2_500;
export const MAX_REDIRECT_HOPS = 5;

const BLOCKED_HOSTNAMES = new Set(['localhost', 'metadata.google.internal']);

function isPrivateIpv4(a: number, b: number, c = 0): boolean {
  if (a === 127 || a === 10 || a === 0) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 169 && b === 254) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  if (a === 192 && b === 88 && c === 99) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 198 && b === 51 && c === 100) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateIpv6(bytes: Uint8Array): boolean {
  if (bytes.length !== 16) return true;
  const firstSixZero = bytes.slice(0, 6).every((byte) => byte === 0);
  if (firstSixZero) return true;
  if (bytes[0] === 0xfe && (bytes[1] & 0xc0) === 0x80) return true;
  if ((bytes[0] & 0xfe) === 0xfc) return true;
  if (bytes[0] === 0x20 && bytes[1] === 0x02) return true;
  if (bytes[0] === 0xff) return true;
  if (bytes[0] === 0x20 && bytes[1] === 0x01 && bytes[2] === 0x0d && bytes[3] === 0xb8) return true;
  return false;
}

function ipv6ToBytes(hostname: string): Uint8Array | null {
  const bare = hostname.replace(/^\[|\]$/g, '');
  if (isIP(bare) !== 6) {
    return null;
  }
  const expandDotted = (groups: string[]): string[] | null => {
    const out: string[] = [];
    for (const part of groups) {
      const dotted = part.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
      if (dotted) {
        const [a, b, c, d] = dotted.slice(1).map(Number);
        if ([a, b, c, d].some((n) => n > 255)) {
          return null;
        }
        out.push(((a << 8) | b).toString(16), ((c << 8) | d).toString(16));
        continue;
      }
      out.push(part);
    }
    return out;
  };
  const doubled = bare.split('::');
  if (doubled.length > 2) {
    return null;
  }
  const head = expandDotted(doubled[0] ? doubled[0].split(':') : []);
  const tail = expandDotted(doubled.length === 2 && doubled[1] ? doubled[1].split(':') : []);
  if (!head || !tail) {
    return null;
  }
  const fill = 8 - head.length - tail.length;
  if (doubled.length === 1 ? fill !== 0 : fill < 1) {
    return null;
  }
  const groups = [...head, ...Array.from({ length: Math.max(0, fill) }, () => '0'), ...tail];
  if (groups.length !== 8) {
    return null;
  }
  const bytes = new Uint8Array(16);
  for (const [index, part] of groups.entries()) {
    if (!/^[0-9a-fA-F]{1,4}$/.test(part)) {
      return null;
    }
    const value = parseInt(part, 16);
    bytes[index * 2] = value >> 8;
    bytes[index * 2 + 1] = value & 0xff;
  }
  return bytes;
}

export function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  if (BLOCKED_HOSTNAMES.has(host) || host.endsWith('.local') || host.endsWith('.internal')) {
    return true;
  }
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    return isPrivateIpv4(Number(ipv4[1]), Number(ipv4[2]), Number(ipv4[3]));
  }
  const v6 = ipv6ToBytes(host);
  if (v6) {
    return isPrivateIpv6(v6);
  }
  return false;
}

export function assertFetchableUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`Invalid URL: ${raw}`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('Only http and https URLs can be fetched.');
  }
  if (url.username || url.password) {
    throw new Error('URLs with embedded credentials are not allowed.');
  }
  if (isPrivateHost(url.hostname)) {
    throw new Error('Refusing to fetch private/local network addresses.');
  }
  return url;
}

export interface ResolvedPublicUrl {
  url: URL;
  addresses: LookupAddress[];
}

/**
 * SSRF pre-request rule: resolves every DNS address for the hostname,
 * refuses when any is private/special, and returns the validated public
 * addresses so the request can pin its connection to one of them.
 */
export async function resolvePublicUrl(raw: string): Promise<ResolvedPublicUrl> {
  const url = assertFetchableUrl(raw);
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host) !== 0) {
    const family = isIP(host) === 4 ? 4 : 6;
    return { url, addresses: [{ address: host, family }] };
  }
  let addresses: LookupAddress[];
  try {
    addresses = await lookup(host, { all: true, verbatim: true });
  } catch {
    throw new Error(`Could not resolve host: ${host}`);
  }
  if (addresses.length === 0) {
    throw new Error(`Could not resolve host: ${host}`);
  }
  for (const address of addresses) {
    if (address.family === 4) {
      const [a, b, c] = address.address.split('.').map(Number);
      if (isPrivateIpv4(a, b, c)) {
        throw new Error('Refusing to fetch private/local network addresses.');
      }
    } else {
      const v6 = ipv6ToBytes(address.address);
      if (v6 && isPrivateIpv6(v6)) {
        throw new Error('Refusing to fetch private/local network addresses.');
      }
    }
  }
  return { url, addresses };
}

export async function assertPublicResolvedUrl(raw: string): Promise<URL> {
  return (await resolvePublicUrl(raw)).url;
}

function choosePinnedAddress(addresses: LookupAddress[]): LookupAddress {
  return addresses.find((address) => address.family === 4) ?? addresses[0];
}

function pinnedDispatcher(address: LookupAddress): Agent {
  return new Agent({
    connect: {
      lookup: ((
        _hostname: string,
        options: { all?: boolean } | undefined,
        callback: (...args: unknown[]) => void
      ) => {
        if (options?.all) {
          callback(null, [{ address: address.address, family: address.family }]);
        } else {
          callback(null, address.address, address.family);
        }
      }) as never,
    },
  });
}

/** Resolves one redirect hop; returns null when the response is final. */
export function redirectTarget(response: Response, previous: URL): URL | null {
  if (response.status < 300 || response.status >= 400) {
    return null;
  }
  const location = response.headers.get('location');
  if (!location) {
    return null;
  }
  return new URL(location, previous);
}

export async function followPublicRedirects(
  rawUrl: string,
  fetchImpl?: typeof fetch,
  options: { signal?: AbortSignal } = {}
): Promise<{ response: Response; url: URL }> {
  const usePinnedFetch = fetchImpl === undefined || fetchImpl === globalThis.fetch;
  const impl = fetchImpl ?? fetch;
  let current = await resolvePublicUrl(rawUrl);
  for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop += 1) {
    const controller = new AbortController();
    const onAbort = (): void => controller.abort();
    options.signal?.addEventListener('abort', onAbort, { once: true });
    if (options.signal?.aborted) {
      controller.abort();
    }
    const agent = usePinnedFetch ? pinnedDispatcher(choosePinnedAddress(current.addresses)) : null;
    let response: Response;
    try {
      response = await impl(current.url, {
        redirect: 'manual',
        signal: controller.signal,
        ...(agent ? { dispatcher: agent } : {}),
      } as RequestInit);
    } catch (error) {
      await agent?.destroy().catch(() => undefined);
      options.signal?.removeEventListener('abort', onAbort);
      throw error;
    }
    options.signal?.removeEventListener('abort', onAbort);
    if (agent) {
      void agent.close().catch(() => undefined);
    }
    const next = redirectTarget(response, current.url);
    if (!next) {
      return { response, url: current.url };
    }
    await response.body?.cancel().catch(() => undefined);
    if (hop === MAX_REDIRECT_HOPS) {
      throw new Error(`Too many redirects (more than ${MAX_REDIRECT_HOPS}).`);
    }
    current = await resolvePublicUrl(next.toString());
  }
  throw new Error(`Too many redirects (more than ${MAX_REDIRECT_HOPS}).`);
}

export function parseRobotsForStar(robotsTxt: string, pathname: string): boolean {
  let applies = false;
  for (const rawLine of robotsTxt.split('\n')) {
    const line = rawLine.split('#')[0].trim();
    const [rawKey, ...rest] = line.split(':');
    if (rest.length === 0) continue;
    const key = rawKey.trim().toLowerCase();
    const value = rest.join(':').trim();
    if (key === 'user-agent') {
      applies = value === '*';
    } else if (applies && key === 'disallow' && value.length > 0) {
      if (pathname.startsWith(value)) {
        return true;
      }
    }
  }
  return false;
}

export async function isBlockedByRobots(url: URL): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ROBOTS_TIMEOUT_MS);
    const robotsUrl = new URL(url.toString());
    robotsUrl.pathname = '/robots.txt';
    robotsUrl.search = '';
    robotsUrl.hash = '';
    const { response } = await followPublicRedirects(
      robotsUrl.toString(),
      undefined,
      { signal: controller.signal }
    );
    clearTimeout(timer);
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      return false;
    }
    return parseRobotsForStar(await response.text(), url.pathname);
  } catch {
    return false;
  }
}
