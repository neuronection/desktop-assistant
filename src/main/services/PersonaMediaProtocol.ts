import { protocol } from 'electron';
import { PERSONA_MEDIA_ASSET_ID_RE, PERSONA_MEDIA_SCHEME } from '@shared/personas';

export interface PersonaMediaProtocolTarget {
  registerSchemesAsPrivileged(schemes: { scheme: string; privileges: Record<string, boolean> }[]): void;
  handle(scheme: string, handler: (request: Request) => Response | Promise<Response>): void;
}

export const PERSONA_MEDIA_PRIVILEGES = {
  standard: true,
  secure: true,
  supportFetchAPI: true,
} as const;

export interface PersonaMediaReader {
  read(
    assetId: string,
    variant: 'original' | 'thumb'
  ): Promise<{ data: Buffer; mime: string } | null>;
}

function notFound(): Response {
  return new Response(null, { status: 404 });
}

/**
 * Safe local media protocol (plan 253): `persona-media://asset/<sha256>` and
 * `persona-media://asset/<sha256>/thumb`. Traversal, unknown assets, foreign
 * schemes and malformed URLs are total 404s; no filesystem path or remote URL
 * ever comes from the request.
 */
export function createPersonaMediaProtocolHandler(
  reader: PersonaMediaReader
): (request: Request) => Promise<Response> {
  return async (request) => {
    try {
      const url = new URL(request.url);
      if (
        url.protocol !== `${PERSONA_MEDIA_SCHEME}:` ||
        url.hostname !== 'asset' ||
        url.username !== '' ||
        url.password !== '' ||
        url.port !== ''
      ) {
        return notFound();
      }
      if (url.search !== '' || url.hash !== '') {
        return notFound();
      }
      const segments = url.pathname.split('/');
      if (segments[0] !== '' || segments.length < 2 || segments.length > 3) {
        return notFound();
      }
      const assetId = segments[1];
      if (!PERSONA_MEDIA_ASSET_ID_RE.test(assetId)) {
        return notFound();
      }
      let variant: 'original' | 'thumb' = 'original';
      if (segments.length === 3) {
        if (segments[2] !== 'thumb') {
          return notFound();
        }
        variant = 'thumb';
      }
      const file = await reader.read(assetId, variant);
      if (!file) {
        return notFound();
      }
      return new Response(new Uint8Array(file.data), {
        status: 200,
        headers: {
          'Content-Type': file.mime,
          'Content-Length': String(file.data.length),
          'Cache-Control': 'private, max-age=31536000, immutable',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    } catch {
      return notFound();
    }
  };
}

export function registerPersonaMediaScheme(target: PersonaMediaProtocolTarget = protocol): void {
  target.registerSchemesAsPrivileged([
    { scheme: PERSONA_MEDIA_SCHEME, privileges: { ...PERSONA_MEDIA_PRIVILEGES } },
  ]);
}

export function registerPersonaMediaProtocol(
  reader: PersonaMediaReader,
  target: PersonaMediaProtocolTarget = protocol
): void {
  target.handle(PERSONA_MEDIA_SCHEME, createPersonaMediaProtocolHandler(reader));
}
